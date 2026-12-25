import { packPosition, unpackPosition } from "@pliegue/protocol";
import { DT_MS, HERO_SPEED, NavGrid, TEST_MAP, type Team } from "@pliegue/sim";
import { sendMove, sendStop, type MatchRoom } from "./net/connection.ts";
import { RenderClock, Track } from "./net/interpolation.ts";
import { Predictor } from "./net/predictor.ts";
import type { Scene, UnitView } from "./render/scene.ts";
import { players, stats, status } from "./ui/store.ts";

/** Con el botón pulsado, el destino se actualiza como mucho cada tantos ms. */
const DRAG_INTERVAL = 100;
/** Tras una pausa larga no se recuperan todos los pasos: ya corrige el servidor. */
const MAX_STEPS_PER_FRAME = 5;

interface Remote {
  view: UnitView;
  track: Track;
}

export class Game {
  private readonly nav = new NavGrid(TEST_MAP);
  private readonly clock = new RenderClock();
  private readonly remotes = new Map<string, Remote>();
  private me?: { predictor: Predictor; view: UnitView; team: Team };

  private readonly pos = { x: 0, y: 0 };
  private readonly pointer = { x: 0, y: 0, down: false, lastSent: 0 };
  private readonly abort = new AbortController();
  private acc = 0;
  private last = performance.now();
  private raf = 0;
  private lastTick = -1;

  private frames = 0;
  private busyMs = 0;
  private statsAt = performance.now();
  private ping = 0;

  constructor(private readonly room: MatchRoom, private readonly scene: Scene) {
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

  private listen(): void {
    const { signal } = this.abort;
    const canvas = this.scene.canvas;
    canvas.addEventListener("contextmenu", (e) => e.preventDefault(), { signal });
    canvas.addEventListener(
      "pointerdown",
      (e) => {
        if (e.button !== 2) return;
        canvas.setPointerCapture(e.pointerId);
        this.pointer.down = true;
        this.pointer.x = e.offsetX;
        this.pointer.y = e.offsetY;
        this.moveToPointer(true);
      },
      { signal },
    );
    canvas.addEventListener(
      "pointermove",
      (e) => {
        this.pointer.x = e.offsetX;
        this.pointer.y = e.offsetY;
        // Si el botón se soltó fuera de la ventana no llega `pointerup`.
        if (!(e.buttons & 2)) this.pointer.down = false;
      },
      { signal },
    );
    for (const type of ["pointerup", "pointercancel"] as const)
      canvas.addEventListener(type, () => (this.pointer.down = false), { signal });
    window.addEventListener(
      "keydown",
      (e) => {
        if (e.code === "KeyS" && !e.repeat && this.me) sendStop(this.room, this.me.predictor.order(null));
      },
      { signal },
    );
  }

  private moveToPointer(showMarker: boolean): void {
    if (!this.me) return;
    this.pointer.lastSent = performance.now();
    const p = this.scene.toWorld(this.pointer.x, this.pointer.y);
    // Se predice con la misma precisión que recibirá el servidor, para que la ruta sea idéntica.
    const target = {
      x: unpackPosition(packPosition(Math.max(0, Math.min(TEST_MAP.width, p.x)))),
      y: unpackPosition(packPosition(Math.max(0, Math.min(TEST_MAP.height, p.y)))),
    };
    sendMove(this.room, this.me.predictor.order(target), target);
    if (showMarker) this.scene.showMarker(target.x, target.y, this.me.team);
  }

  private onState(): void {
    const { state, sessionId } = this.room;
    const { tick, units } = state;
    if (tick === this.lastTick) return;
    this.lastTick = tick;
    this.clock.onSnapshot(tick, performance.now());

    units.forEach((u, id) => {
      const x = unpackPosition(u.x);
      const y = unpackPosition(u.y);
      if (id === sessionId) {
        this.me ??= {
          predictor: new Predictor(this.nav, x, y, HERO_SPEED),
          view: this.scene.addUnit(u.name, u.team as Team, x, y),
          team: u.team as Team,
        };
        this.me.predictor.reconcile(u.ackSeq, tick - u.ackTick, x, y);
      } else {
        let remote = this.remotes.get(id);
        if (!remote) {
          remote = { view: this.scene.addUnit(u.name, u.team as Team, x, y), track: new Track() };
          this.remotes.set(id, remote);
        }
        remote.track.push(tick, x, y);
      }
    });
    for (const [id, remote] of this.remotes) {
      if (units.has(id)) continue;
      this.scene.removeUnit(remote.view);
      this.remotes.delete(id);
    }
    if (players.value !== units.size) players.value = units.size;
  }

  private readonly frame = (now: number): void => {
    this.raf = requestAnimationFrame(this.frame);
    const started = performance.now();
    const ms = Math.max(0, now - this.last);
    this.last = now;

    if (this.pointer.down && started - this.pointer.lastSent >= DRAG_INTERVAL) this.moveToPointer(false);

    if (this.me) {
      const { predictor, view } = this.me;
      this.acc = Math.min(this.acc + ms, DT_MS * MAX_STEPS_PER_FRAME);
      while (this.acc >= DT_MS) {
        this.acc -= DT_MS;
        predictor.step();
      }
      predictor.smooth(ms);
      predictor.sample(this.acc / DT_MS, this.pos);
      this.scene.updateUnit(view, this.pos.x, this.pos.y, true, ms);
      this.scene.follow(this.pos.x, this.pos.y);
    }

    const renderTick = this.clock.advance(performance.now(), ms);
    for (const [id, { view, track }] of this.remotes) {
      this.pos.x = view.lastX;
      this.pos.y = view.lastY;
      track.sample(renderTick, this.pos);
      this.scene.updateUnit(view, this.pos.x, this.pos.y, this.room.state.units.get(id)?.connected ?? false, ms);
    }

    this.scene.render(ms);
    this.measure(started);
  };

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
    const point = (v: UnitView) => ({ x: v.lastX, y: v.lastY });
    return {
      me: this.me && point(this.me.view),
      others: [...this.remotes.values()].map((r) => point(r.view)),
      server: [...this.room.state.units.entries()].map(([id, u]) => ({
        mine: id === this.room.sessionId,
        x: unpackPosition(u.x),
        y: unpackPosition(u.y),
      })),
      stats: stats.value,
    };
  }
}
