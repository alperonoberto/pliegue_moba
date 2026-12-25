import { DIRECTION_SCALE, Ev, Flag, Msg, packPosition, unpackPosition, type UnitState, type WireEvent } from "@pliegue/protocol";
import {
  CHAMPIONS, DT_MS, isStructure, Kind, MAP, NavGrid, obstacles, statsOf, TICK_RATE,
  type Point, type Slot, type Team,
} from "@pliegue/sim";
import { send, type MatchRoom } from "./net/connection.ts";
import { RenderClock, Track } from "./net/interpolation.ts";
import { Predictor, type Truth } from "./net/predictor.ts";
import type { Viewer } from "./render/fog.ts";
import { drawMinimap } from "./render/minimap.ts";
import { TEAM_COLORS } from "./render/palette.ts";
import type { Scene } from "./render/scene.ts";
import type { UnitView } from "./render/unitView.ts";
import { announce, clock, cooldowns, hero, level, phase, roster, stats, status, winner } from "./ui/store.ts";

/** Con el botón pulsado, el destino se actualiza como mucho cada tantos ms. */
const DRAG_INTERVAL = 100;
/** Tras una pausa larga no se recuperan todos los pasos: ya corrige el servidor. */
const MAX_STEPS_PER_FRAME = 5;
const HUD_INTERVAL = 100;
/** Margen alrededor de una unidad para acertar al hacer clic. */
const CLICK_SLACK = 22;
/** Alcance de la tecla A alrededor del cursor. */
const NEAREST_RANGE = 450;
/** Tras lanzar una habilidad se ignora la tecla hasta que responda el servidor, o como mucho este tiempo. */
const CAST_LOCK = 400;
/** Se puede pedir una habilidad un poco antes de que esté lista; el servidor lo admite. */
const EARLY_CAST = 0.08;

const SLOT_KEYS: Record<string, Slot> = { KeyQ: 0, KeyW: 1, KeyE: 2, KeyR: 3 };

interface Entity {
  readonly id: number;
  readonly view: UnitView;
  /** Posiciones pasadas, para interpolar. El jugador local no la usa. */
  readonly track: Track;
}

export class Game {
  private readonly nav = new NavGrid(MAP, obstacles(MAP));
  private readonly clock = new RenderClock();
  private readonly entities = new Map<number, Entity>();
  /** Caídos en este tick: se arrugan al desaparecer. El resto solo ha entrado en la niebla. */
  private readonly dead = new Set<number>();
  private me?: { entity: Entity; predictor: Predictor };
  private seq = 0;

  private readonly pos = { x: 0, y: 0 };
  private readonly pointer = { x: 0, y: 0, dragging: false, lastSent: 0 };
  private readonly castAt = [-Infinity, -Infinity, -Infinity, -Infinity];
  private readonly abort = new AbortController();
  private acc = 0;
  private last = performance.now();
  private raf = 0;
  private lastTick = -1;
  private lastTickAt = 0;

  private frames = 0;
  private busyMs = 0;
  private statsAt = performance.now();
  private hudAt = 0;
  private ping = 0;

  constructor(private readonly room: MatchRoom, private readonly scene: Scene) {
    const start = MAP.spawns[(room.state.players?.get(room.sessionId)?.team ?? 0) as Team][0]!;
    scene.follow(start.x, start.y);
    room.onMessage(Msg.Events, (events: WireEvent[]) => {
      for (const e of events) this.onEvent(e);
    });
    room.onStateChange(() => this.onState());
    room.onDrop(() => (status.value = "reconectando"));
    room.onReconnect(() => (status.value = "jugando"));
    if (room.state?.units) this.onState();
    this.listen();
    this.raf = requestAnimationFrame(this.frame);
  }

  destroy(): void {
    cancelAnimationFrame(this.raf);
    this.abort.abort();
    this.scene.destroy();
  }

  private get team(): Team {
    return (this.room.state.players.get(this.room.sessionId)?.team ?? 0) as Team;
  }

  // ----------------------------------------------------------------- Controles

  private listen(): void {
    const { signal } = this.abort;
    const { canvas } = this.scene;
    canvas.addEventListener("contextmenu", (e) => e.preventDefault(), { signal });
    canvas.addEventListener(
      "pointerdown",
      (e) => {
        this.pointer.x = e.offsetX;
        this.pointer.y = e.offsetY;
        if (e.button !== 2) return;
        canvas.setPointerCapture(e.pointerId);
        const enemy = this.enemyAt(this.cursor(), CLICK_SLACK);
        if (enemy) this.attack(enemy);
        else {
          this.pointer.dragging = true;
          this.moveToPointer(true);
        }
      },
      { signal },
    );
    canvas.addEventListener(
      "pointermove",
      (e) => {
        this.pointer.x = e.offsetX;
        this.pointer.y = e.offsetY;
        // Si el botón se soltó fuera de la ventana no llega `pointerup`.
        if (!(e.buttons & 2)) this.pointer.dragging = false;
      },
      { signal },
    );
    for (const type of ["pointerup", "pointercancel"] as const)
      canvas.addEventListener(type, () => (this.pointer.dragging = false), { signal });
    window.addEventListener(
      "keydown",
      (e) => {
        if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || !this.me) return;
        const slot = SLOT_KEYS[e.code];
        if (slot !== undefined) this.cast(slot);
        else if (e.code === "KeyS") {
          this.pointer.dragging = false;
          this.me.predictor.order(++this.seq, { type: "stop" });
          send.stop(this.room, this.seq);
        } else if (e.code === "KeyA") {
          const enemy = this.enemyAt(this.cursor(), NEAREST_RANGE);
          if (enemy) this.attack(enemy);
          else this.moveToPointer(true);
        }
      },
      { signal },
    );
  }

  /** Punto del mundo bajo el cursor, con la precisión que recibirá el servidor. */
  private cursor(): Point {
    const p = this.scene.toWorld(this.pointer.x, this.pointer.y);
    return {
      x: unpackPosition(packPosition(Math.max(0, Math.min(MAP.width, p.x)))),
      y: unpackPosition(packPosition(Math.max(0, Math.min(MAP.height, p.y)))),
    };
  }

  private enemyAt({ x, y }: Point, slack: number): Entity | null {
    let best: Entity | null = null;
    let bestD = Infinity;
    for (const e of this.entities.values()) {
      const { state } = e.view;
      if (state.team === this.team || state.flags & Flag.Protected) continue;
      const d = Math.hypot(e.view.x - x, e.view.y - y) - e.view.radius;
      if (d <= slack && d < bestD) {
        bestD = d;
        best = e;
      }
    }
    return best;
  }

  private moveToPointer(showMarker: boolean): void {
    if (!this.me) return;
    this.pointer.lastSent = performance.now();
    const target = this.cursor();
    this.me.predictor.order(++this.seq, { type: "move", ...target });
    send.move(this.room, this.seq, target);
    if (showMarker) this.scene.effects.marker(target.x, target.y, TEAM_COLORS[this.team].mid);
  }

  private attack(enemy: Entity): void {
    if (!this.me) return;
    this.pointer.dragging = false;
    const range = CHAMPIONS[this.me.entity.view.state.champion]!.stats.range;
    this.me.predictor.order(++this.seq, { type: "attack", target: enemy.id, reach: range + enemy.view.radius });
    send.attack(this.room, this.seq, enemy.id);
    this.scene.effects.ripple(enemy.view.x, enemy.view.y, enemy.view.radius + 25, 0x9e2c1b);
  }

  private cast(slot: Slot): void {
    if (!this.me) return;
    const now = performance.now();
    if (now - this.castAt[slot]! < CAST_LOCK || this.cooldown(slot) > EARLY_CAST) return;
    const { view } = this.me.entity;
    const ability = CHAMPIONS[view.state.champion]!.abilities[slot];
    const target = this.cursor();
    if (ability.type === "dash") {
      if (view.state.flags & Flag.Rooted) return;
      this.pointer.dragging = false;
      this.me.predictor.order(++this.seq, { type: "dash", ...target, distance: ability.distance });
      send.dash(this.room, this.seq, slot, target);
    } else {
      send.cast(this.room, slot, target);
      if (ability.type !== "buff") view.aim(target.x, target.y);
    }
    this.castAt[slot] = now;
  }

  /** Segundos que faltan para que una habilidad esté lista. */
  private cooldown(slot: Slot): number {
    const h = this.room.state.heroes.get(this.room.sessionId);
    if (!h) return 0;
    const ready = [h.ready0, h.ready1, h.ready2, h.ready3][slot]!;
    const tick = this.lastTick + (performance.now() - this.lastTickAt) / DT_MS;
    return Math.max(0, (ready - tick) / TICK_RATE);
  }

  // ----------------------------------------------------------- Lo que llega

  private onState(): void {
    const { state, sessionId } = this.room;
    const { tick, units } = state;
    if (tick === this.lastTick) return;
    this.lastTick = tick;
    this.lastTickAt = performance.now();
    this.clock.onSnapshot(tick, this.lastTickAt);

    const myUnit = state.players.get(sessionId)?.unit;
    units.forEach((u, key) => {
      const id = Number(key);
      const x = unpackPosition(u.x);
      const y = unpackPosition(u.y);
      let entity = this.entities.get(id);
      // Tras una reconexión el estado puede llegar en objetos nuevos.
      if (entity && entity.view.state !== u) {
        this.remove(entity);
        entity = undefined;
      }
      if (!entity) {
        entity = { id, view: this.scene.addUnit(u, this.nameOf(id), id === myUnit), track: new Track() };
        entity.view.place(x, y);
        this.entities.set(id, entity);
      }
      entity.track.push(tick, x, y);
    });
    for (const entity of this.entities.values()) if (!units.has(String(entity.id))) this.remove(entity);
    this.dead.clear();
    this.updateMe(myUnit);
  }

  private updateMe(myUnit: number | undefined): void {
    const { state, sessionId } = this.room;
    const entity = myUnit === undefined ? undefined : this.entities.get(myUnit);
    const h = state.heroes.get(sessionId);
    if (!entity || !h) {
      this.me = undefined;
      return;
    }
    // Mientras no había conexión, un bot ha dado órdenes por nosotros: la numeración sigue desde las suyas.
    this.seq = Math.max(this.seq, h.ackSeq);
    const u = entity.view.state;
    const truth: Truth = {
      ackSeq: h.ackSeq,
      steps: state.tick - h.ackTick,
      x: unpackPosition(u.x),
      y: unpackPosition(u.y),
      speed: h.speed,
      dash: h.dashX || h.dashY ? { x: unpackPosition(h.dashX), y: unpackPosition(h.dashY) } : null,
    };
    if (this.me?.entity !== entity) {
      this.me = { entity, predictor: new Predictor(this.nav, truth, (id) => this.locate(id)) };
      this.castAt.fill(-Infinity);
    } else this.me.predictor.reconcile(truth);
  }

  /** Última posición recibida de una unidad: la más reciente, no la que se está dibujando. */
  private locate(id: number): Point | undefined {
    const u = this.room.state.units.get(String(id));
    return u && { x: unpackPosition(u.x), y: unpackPosition(u.y) };
  }

  private remove(entity: Entity): void {
    this.entities.delete(entity.id);
    const sprite = entity.view.destroy(this.dead.has(entity.id));
    if (sprite) this.scene.effects.crumple(sprite);
  }

  private nameOf(unit: number): string | undefined {
    for (const p of this.room.state.players.values()) if (p.unit === unit) return p.name;
    return undefined;
  }

  private onEvent(e: WireEvent): void {
    const { effects } = this.scene;
    const view = (id: number) => this.entities.get(id)?.view;
    switch (e[0]) {
      case Ev.Shot: {
        const target = view(e[2]);
        if (!target) return;
        const source = view(e[1]);
        source?.aim(target.x, target.y);
        // Quien dispara desde la niebla no se ve, pero su proyectil sí. Se usa un color y tamaño genéricos.
        const kind = source?.state.kind as Kind | undefined;
        const speed = kind === undefined ? 1200 : kind === Kind.Hero ? CHAMPIONS[source!.state.champion]!.stats.projectileSpeed : statsOf(kind).projectileSpeed;
        const from = source ?? { x: unpackPosition(e[3]), y: unpackPosition(e[4]) };
        effects.shot(from, target, (1 - target.state.team) as Team, speed, kind === Kind.Tower || kind === Kind.Siege);
        break;
      }
      case Ev.Swing: {
        const target = view(e[2]);
        if (target) view(e[1])?.strike(target.x, target.y);
        break;
      }
      case Ev.Bolt: {
        const [, id, champion, slot, team, x, y, dx, dy] = e;
        effects.bolt(id, champion, slot as Slot, team as Team, unpackPosition(x), unpackPosition(y), dx / DIRECTION_SCALE, dy / DIRECTION_SCALE, team !== this.team);
        break;
      }
      case Ev.BoltEnd:
        effects.boltEnd(e[1], unpackPosition(e[2]), unpackPosition(e[3]));
        break;
      case Ev.Cast: {
        const [, source, champion, slot, team, x, y] = e;
        const at = { x: unpackPosition(x), y: unpackPosition(y) };
        view(source)?.aim(at.x, at.y);
        effects.cast(champion, slot as Slot, team as Team, at.x, at.y, team !== this.team);
        break;
      }
      case Ev.Damage: {
        const target = view(e[1]);
        if (target) effects.damage(target.x, target.y - target.radius, e[2]);
        break;
      }
      case Ev.Kill: {
        this.dead.add(e[2]);
        const victim = this.playerOf(e[2]);
        const killer = this.playerOf(e[1]);
        if (victim) announce(killer ? `${killer.name} ha arrugado a ${victim.name}` : `${victim.name} ha caído`, (1 - victim.team) as Team);
        break;
      }
      case Ev.Demolished: {
        this.dead.add(e[1]);
        const team = e[3] as Team;
        const owner = team === 0 ? "Índigo" : "Bermellón";
        announce(e[2] === Kind.Core ? `Ha caído el Gran Sello de ${owner}` : `Ha caído un tintero de ${owner}`, (1 - team) as Team);
        break;
      }
      case Ev.Death:
        this.dead.add(e[1]);
        break;
    }
  }

  private playerOf(unit: number) {
    for (const p of this.room.state.players.values()) if (p.unit === unit) return p;
    return undefined;
  }

  // ---------------------------------------------------------------- Fotograma

  private readonly frame = (now: number): void => {
    this.raf = requestAnimationFrame(this.frame);
    const started = performance.now();
    const ms = Math.max(0, now - this.last);
    this.last = now;

    if (this.pointer.dragging && started - this.pointer.lastSent >= DRAG_INTERVAL) this.moveToPointer(false);

    if (this.me) {
      const { predictor, entity } = this.me;
      this.acc = Math.min(this.acc + ms, DT_MS * MAX_STEPS_PER_FRAME);
      while (this.acc >= DT_MS) {
        this.acc -= DT_MS;
        predictor.step();
      }
      predictor.smooth(ms);
      predictor.sample(this.acc / DT_MS, this.pos);
      entity.view.update(this.pos.x, this.pos.y, true, ms);
      this.scene.follow(this.pos.x, this.pos.y);
    }

    const renderTick = this.clock.advance(started, ms);
    for (const entity of this.entities.values()) {
      if (entity === this.me?.entity) continue;
      const { view, track } = entity;
      this.pos.x = view.x;
      this.pos.y = view.y;
      track.sample(renderTick, this.pos);
      view.update(this.pos.x, this.pos.y, this.isConnected(entity), ms);
    }

    const hovered = this.me ? this.enemyAt(this.cursor(), CLICK_SLACK) : null;
    this.scene.setHighlight(hovered?.view ?? null);
    this.scene.render(this.viewers(), ms);

    if (started - this.hudAt >= HUD_INTERVAL) {
      this.hudAt = started;
      this.updateHud();
    }
    this.measure(started);
  };

  private isConnected(entity: Entity): boolean {
    return entity.view.state.kind !== Kind.Hero || (this.playerOf(entity.id)?.connected ?? true);
  }

  private *viewers(): Generator<Viewer> {
    for (const { view } of this.entities.values()) {
      const { state } = view;
      if (state.team !== this.team) continue;
      const vision = state.kind === Kind.Hero ? CHAMPIONS[state.champion]!.stats.vision : statsOf(state.kind as Exclude<Kind, 0>).vision;
      yield { x: view.x, y: view.y, vision };
    }
  }

  private updateHud(): void {
    const { state, sessionId } = this.room;
    phase.value = state.phase as typeof phase.value;
    winner.value = state.winner as Team;
    level.value = state.level as typeof level.value;
    const seconds = Math.max(0, Math.floor((state.tick - state.startTick) / TICK_RATE));
    clock.value = seconds;

    const list = [...state.players.entries()].map(([id, p]) => ({
      id, name: p.name, team: p.team as Team, champion: p.champion, kills: p.kills, deaths: p.deaths, connected: p.connected, bot: p.bot, me: id === sessionId,
    }));
    if (JSON.stringify(list) !== JSON.stringify(roster.value)) roster.value = list;

    const u = this.me?.entity.view.state as UnitState | undefined;
    const respawnAt = state.players.get(sessionId)?.respawnAt ?? 0;
    hero.value = {
      hp: u?.hp ?? 0,
      maxHp: u?.maxHp ?? hero.value.maxHp,
      shield: u?.shield ?? 0,
      respawn: respawnAt ? Math.max(1, Math.ceil((respawnAt - state.tick) / TICK_RATE)) : 0,
    };
    cooldowns.value = [this.cooldown(0), this.cooldown(1), this.cooldown(2), this.cooldown(3)];

    const minimap = document.getElementById("minimapa") as HTMLCanvasElement | null;
    if (minimap) drawMinimap(minimap, [...this.entities.values()].map((e) => e.view), this.me?.entity.view);
  }

  private measure(started: number): void {
    const now = performance.now();
    this.frames++;
    this.busyMs += now - started;
    const elapsed = now - this.statsAt;
    if (elapsed < 500) return;
    this.room.ping((ms) => (this.ping = ms));
    stats.value = {
      fps: Math.round((this.frames * 1000) / elapsed),
      frameMs: this.busyMs / this.frames,
      ping: Math.round(this.ping),
      delay: Math.round(this.clock.delay),
      corrections: this.me?.predictor.corrections ?? 0,
      lastCorrection: this.me?.predictor.lastCorrection ?? 0,
    };
    this.frames = 0;
    this.busyMs = 0;
    this.statsAt = now;
  }

  /** Lo que se está dibujando ahora mismo. Lo usan las pruebas de navegador. */
  inspect() {
    const truth = this.me && this.locate(this.me.entity.id);
    return {
      phase: this.room.state.phase,
      tick: this.room.state.tick,
      me: this.me && { id: this.me.entity.id, x: this.me.entity.view.x, y: this.me.entity.view.y, hp: this.me.entity.view.state.hp },
      truth,
      units: [...this.entities.values()].map(({ id, view }) => ({
        id, x: view.x, y: view.y, kind: view.state.kind, team: view.state.team, hp: view.state.hp, maxHp: view.state.maxHp,
        structure: isStructure(view.state.kind as Kind),
      })),
      stats: stats.value,
    };
  }

  /** Posición en pantalla de un punto del mundo, para las pruebas de navegador. */
  toScreen(p: Point): Point {
    const o = this.scene.toWorld(0, 0);
    const u = this.scene.toWorld(1, 1);
    return { x: (p.x - o.x) / (u.x - o.x), y: (p.y - o.y) / (u.y - o.y) };
  }
}
