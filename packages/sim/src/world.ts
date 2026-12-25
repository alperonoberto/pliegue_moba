import { chase, moveTo, startDash, stepBody, stop } from "./body.ts";
import type { Ability, AreaAbility, ProjectileAbility, Slot } from "./champions.ts";
import { DT, enemyOf, Team, ticks } from "./constants.ts";
import type { GameEvent } from "./events.ts";
import { MAP, obstacles, type GameMap } from "./map.ts";
import { NavGrid } from "./nav.ts";
import { isMinion, isStructure, Kind, SIEGE_STRUCTURE_BONUS } from "./stats.ts";
import { createHero, createUnit, distance2, isHero, statsOf, type Hero, type Unit } from "./unit.ts";

/** Órdenes que cambian el movimiento. Van numeradas para que el cliente pueda corregir su predicción. */
export type MoveOrder =
  | { readonly type: "move"; readonly seq: number; readonly x: number; readonly y: number }
  | { readonly type: "stop"; readonly seq: number }
  | { readonly type: "attack"; readonly seq: number; readonly target: number }
  | { readonly type: "dash"; readonly seq: number; readonly slot: Slot; readonly x: number; readonly y: number };

/** Habilidad que no mueve al campeón. */
export interface CastOrder {
  readonly type: "cast";
  readonly slot: Slot;
  readonly x: number;
  readonly y: number;
}

export type Command = MoveOrder | CastOrder;

interface Shot {
  readonly source: Unit;
  readonly target: Unit;
  x: number;
  y: number;
  readonly speed: number;
  readonly damage: number;
}

interface Bolt {
  readonly id: number;
  readonly source: Hero;
  readonly ability: ProjectileAbility;
  x: number;
  y: number;
  readonly dx: number;
  readonly dy: number;
  readonly fromX: number;
  readonly fromY: number;
  left: number;
  readonly hit: Set<Unit>;
}

interface PendingArea {
  readonly source: Hero;
  readonly ability: AreaAbility;
  readonly x: number;
  readonly y: number;
  readonly at: number;
}

const FIRST_WAVE = ticks(5);
const WAVE_PERIOD = ticks(25);
const SIEGE_EVERY = 3;
/** Cada oleada es algo más fuerte que la anterior, para que las partidas se acaben. */
const WAVE_GROWTH = 0.03;

const RESPAWN_BASE = 6;
const RESPAWN_PER_MINUTE = 1.5;
const RESPAWN_MAX = 25;

const FOUNTAIN_RADIUS = 420;
/** Fracción de la vida que cura la base por segundo. */
const FOUNTAIN_HEAL = 0.15;

const ACQUIRE_RANGE = 650;
const ACQUIRE_EVERY = 5;
const PROVOKE_RANGE = 800;
const PROVOKE_TIME = ticks(2.5);
/** Cada disparo seguido de un tintero al mismo campeón hace más daño. */
const TOWER_RAMP = 0.4;
const TOWER_RAMP_MAX = 3;
const KILL_CREDIT = ticks(10);
/** Margen para habilidades pedidas un instante antes de estar listas, por la latencia. */
const EARLY_CAST = 3;
/** Órdenes por campeón y tick: acota el trabajo que puede provocar un cliente malicioso. */
const MAX_QUEUED = 4;

export interface WorldOptions {
  readonly map?: GameMap;
  /** Si es falso, los campeones pueden pasear pero no hay oleadas ni daño. */
  readonly live?: boolean;
  /** Permiten encadenar partidas sin que se repitan ticks ni identificadores. */
  readonly tick?: number;
  readonly nextId?: number;
}

/** Estado completo de una partida. No sabe nada de red, gráficos ni relojes. */
export class World {
  readonly map: GameMap;
  readonly live: boolean;
  readonly startTick: number;
  tick: number;
  nextId: number;
  winner: Team | null = null;

  /** Rejilla para moverse, y otra sin estructuras para la visión. */
  readonly nav: NavGrid;
  readonly sight: NavGrid;

  /** Solo unidades vivas. */
  readonly units = new Map<number, Unit>();
  readonly heroes = new Map<string, Hero>();
  /** Enemigos que ve cada equipo. */
  readonly seen: Record<Team, Set<Unit>> = { [Team.Indigo]: new Set(), [Team.Bermellon]: new Set() };
  /** Lo ocurrido en el último paso. */
  readonly events: GameEvent[] = [];

  private readonly orders = new Map<Hero, Command[]>();
  private shots: Shot[] = [];
  private bolts: Bolt[] = [];
  private areas: PendingArea[] = [];
  private wave = 0;

  constructor(options: WorldOptions = {}) {
    this.map = options.map ?? MAP;
    this.live = options.live ?? true;
    this.startTick = this.tick = options.tick ?? 0;
    this.nextId = options.nextId ?? 1;
    this.nav = new NavGrid(this.map, obstacles(this.map));
    this.sight = new NavGrid(this.map, this.map.walls);
    for (const s of this.map.structures) {
      const kind = s.kind === "tower" ? Kind.Tower : Kind.Core;
      this.add(createUnit(this.nextId++, kind, s.team, s.x, s.y, statsOf(kind), 1, s.order));
    }
  }

  addHero(player: string, championId: number, team: Team): Hero {
    const spawns = this.map.spawns[team];
    let mates = 0;
    for (const h of this.heroes.values()) if (h.team === team) mates++;
    const at = spawns[mates % spawns.length]!;
    const hero = createHero(this.nextId++, player, championId, team, at.x, at.y);
    hero.ackTick = this.tick;
    this.heroes.set(player, hero);
    this.add(hero);
    return hero;
  }

  removeHero(player: string): void {
    const hero = this.heroes.get(player);
    if (!hero) return;
    this.heroes.delete(player);
    this.orders.delete(hero);
    hero.alive = false;
    this.units.delete(hero.id);
  }

  spawnMinion(kind: typeof Kind.Melee | typeof Kind.Ranged | typeof Kind.Siege, team: Team, x: number, y: number, scale = 1): Unit {
    return this.add(createUnit(this.nextId++, kind, team, x, y, statsOf(kind), scale));
  }

  private add<U extends Unit>(unit: U): U {
    this.units.set(unit.id, unit);
    return unit;
  }

  command(player: string, cmd: Command): void {
    const hero = this.heroes.get(player);
    if (!hero) return;
    const queue = this.orders.get(hero) ?? [];
    this.orders.set(hero, queue);
    queue.push(cmd);
    if (queue.length > MAX_QUEUED) queue.shift();
  }

  canSee(team: Team, u: Unit): boolean {
    return u.team === team || isStructure(u.kind) || this.seen[team].has(u);
  }

  /** Una estructura no recibe daño mientras quede en pie la que la protege. */
  isProtected(u: Unit): boolean {
    if (!isStructure(u.kind) || u.order === 0) return false;
    for (const o of this.units.values()) if (o.team === u.team && isStructure(o.kind) && o.order < u.order) return true;
    return false;
  }

  /** Velocidad con ralentizaciones y mejoras. Los clavados al suelo no se mueven. */
  speedOf(u: Unit): number {
    if (u.rootedUntil > this.tick) return 0;
    let speed = u.stats.speed;
    if (isHero(u) && u.hastedUntil > this.tick) speed *= 1 + u.haste;
    if (u.slowedUntil > this.tick) speed *= 1 - u.slow;
    return speed;
  }

  step(): void {
    this.events.length = 0;
    if (this.winner !== null) {
      this.orders.clear();
      this.tick++;
      return;
    }
    if (this.live) this.spawnWaves();
    this.respawn();
    this.runOrders();

    for (const u of this.units.values()) {
      if (isHero(u)) this.thinkHero(u);
      else if (u.kind !== Kind.Core) this.think(u);
    }
    for (const u of this.units.values()) this.move(u);
    this.separateMinions();
    for (const u of this.units.values()) this.attack(u);
    this.stepShots();
    this.stepBolts();
    this.stepAreas();
    this.recover();
    this.bury();
    this.look();
    this.tick++;
  }

  // ---------------------------------------------------------------- Órdenes

  private runOrders(): void {
    for (const [hero, queue] of this.orders) {
      for (const cmd of queue) {
        if (cmd.type === "cast") {
          if (hero.alive) this.cast(hero, cmd.slot, cmd.x, cmd.y);
          continue;
        }
        if (cmd.seq <= hero.ackSeq) continue;
        hero.ackSeq = cmd.seq;
        hero.ackTick = this.tick;
        if (hero.alive) this.runMove(hero, cmd);
      }
    }
    this.orders.clear();
  }

  private runMove(hero: Hero, cmd: MoveOrder): void {
    // Insistir sobre el mismo objetivo no debe interrumpir el golpe que ya está saliendo.
    if (cmd.type === "attack" && hero.ordered?.id === cmd.target && hero.ordered.alive) return;
    // Cancelar un ataque antes de que salga no gasta el turno.
    if (hero.windup > 0) hero.attackReady = this.tick;
    hero.ordered = hero.target = null;
    hero.windup = 0;
    switch (cmd.type) {
      case "move":
        moveTo(hero, this.nav, cmd.x, cmd.y);
        break;
      case "stop":
        stop(hero);
        break;
      case "attack": {
        const target = this.units.get(cmd.target);
        if (target && this.canAttack(hero, target)) hero.ordered = target;
        else stop(hero);
        break;
      }
      case "dash":
        stop(hero);
        if (hero.champion.abilities[cmd.slot].type === "dash") this.cast(hero, cmd.slot, cmd.x, cmd.y);
        break;
    }
  }

  private cast(hero: Hero, slot: Slot, x: number, y: number): void {
    const ability: Ability = hero.champion.abilities[slot];
    if (hero.ready[slot] > this.tick + EARLY_CAST) return;
    if (ability.type === "dash" && hero.rootedUntil > this.tick) return;
    // El adelanto permitido no acorta la espera total.
    hero.ready[slot] = Math.max(hero.ready[slot], this.tick) + ticks(ability.cooldown);

    let dx = x - hero.x;
    let dy = y - hero.y;
    const len = Math.sqrt(dx * dx + dy * dy);
    dx = len < 1 ? (hero.team === Team.Indigo ? 1 : -1) : dx / len;
    dy = len < 1 ? 0 : dy / len;

    let cx = hero.x;
    let cy = hero.y;
    switch (ability.type) {
      case "projectile": {
        const id = this.nextId++;
        this.bolts.push({
          id, source: hero, ability, dx, dy, x: hero.x, y: hero.y, fromX: hero.x, fromY: hero.y,
          left: ability.range, hit: new Set(),
        });
        this.events.push({ type: "bolt", id, source: hero, championId: hero.championId, slot, x: hero.x, y: hero.y, dx, dy });
        return;
      }
      case "area": {
        const d = ability.fixedRange ? ability.range : Math.min(len, ability.range);
        cx += dx * d;
        cy += dy * d;
        this.areas.push({ source: hero, ability, x: cx, y: cy, at: this.tick + ticks(ability.delay) });
        break;
      }
      case "buff": {
        const until = this.tick + ticks(ability.duration);
        if (ability.moveSpeed) {
          hero.haste = ability.moveSpeed;
          hero.hastedUntil = until;
        }
        if (ability.attackSpeed) {
          hero.frenzy = ability.attackSpeed;
          hero.frenzyUntil = until;
        }
        if (ability.shield) {
          hero.shield = ability.shield;
          hero.shieldUntil = until;
        }
        break;
      }
      case "dash":
        startDash(hero, this.nav, x, y, ability.distance);
        hero.dashHit = ability.hit !== undefined;
        break;
    }
    this.events.push({ type: "cast", source: hero, championId: hero.championId, slot, x: cx, y: cy });
  }

  // ------------------------------------------------------------- Decisiones

  private canAttack(u: Unit, target: Unit): boolean {
    return target.alive && target.team !== u.team && this.canSee(u.team, target) && !this.isProtected(target);
  }

  private inRange(u: Unit, target: Unit, extra = 0): boolean {
    const reach = u.stats.range + target.stats.radius + extra;
    return distance2(u, target) <= reach * reach;
  }

  private thinkHero(hero: Hero): void {
    if (hero.windup > 0) return;
    if (hero.ordered) {
      if (this.canAttack(hero, hero.ordered)) {
        hero.target = hero.ordered;
        chase(hero, this.nav, hero.target.x, hero.target.y, hero.stats.range + hero.target.stats.radius);
      } else {
        hero.ordered = hero.target = null;
        stop(hero);
      }
      return;
    }
    // Quieto y sin órdenes, ataca a lo que tenga al alcance, pero no lo persigue.
    if (hero.dash || hero.leg < hero.path.length) hero.target = null;
    else if (!hero.target || !this.canAttack(hero, hero.target) || !this.inRange(hero, hero.target))
      hero.target = this.findTarget(hero, hero.stats.range);
  }

  /** Súbditos y torres. */
  private think(u: Unit): void {
    if (u.windup > 0) return;
    const tower = u.kind === Kind.Tower;
    const range = tower ? u.stats.range : ACQUIRE_RANGE;
    const valid = (t: Unit, slack = 0) => this.canAttack(u, t) && (tower ? this.inRange(u, t) : distance2(u, t) <= (range + slack) ** 2);

    if (u.provokedBy && (u.provokedUntil <= this.tick || !valid(u.provokedBy, 100))) u.provokedBy = null;
    if (u.target && !valid(u.target, 200)) u.target = null;
    if (u.provokedBy) u.target = u.provokedBy;
    else if (!u.target || (!tower && !isMinion(u.target.kind) && (this.tick + u.id) % ACQUIRE_EVERY === 0))
      u.target = this.findTarget(u, range);

    if (tower) return;
    if (u.target) {
      chase(u, this.nav, u.target.x, u.target.y, u.stats.range + u.target.stats.radius);
    } else {
      const core = this.coreOf(enemyOf(u.team));
      if (core) chase(u, this.nav, core.x, core.y, u.stats.range + core.stats.radius);
    }
  }

  /** El enemigo más cercano, con preferencia por súbditos, luego campeones y por último estructuras. */
  private findTarget(u: Unit, range: number): Unit | null {
    let best: Unit | null = null;
    let bestScore = Infinity;
    for (const t of this.units.values()) {
      if (t.team === u.team) continue;
      const reach = range + t.stats.radius;
      const d = distance2(u, t);
      if (d > reach * reach || !this.canAttack(u, t)) continue;
      const score = d + (isMinion(t.kind) ? 0 : isHero(t) ? 1e8 : 2e8);
      if (score < bestScore) {
        bestScore = score;
        best = t;
      }
    }
    return best;
  }

  private coreOf(team: Team): Unit | null {
    for (const u of this.units.values()) if (u.kind === Kind.Core && u.team === team) return u;
    return null;
  }

  // ------------------------------------------------------------- Movimiento

  private move(u: Unit): void {
    if (isStructure(u.kind)) return;
    u.speed = this.speedOf(u);
    if (u.windup > 0 && !u.dash) return;
    stepBody(u, DT);
    if (isHero(u) && u.dashHit) this.dashStrike(u);
  }

  private dashStrike(hero: Hero): void {
    for (const ability of hero.champion.abilities) {
      if (ability.type !== "dash" || !ability.hit) continue;
      for (const t of this.units.values()) {
        if (!this.isAbilityTarget(hero, t)) continue;
        const reach = ability.hit.width / 2 + t.stats.radius;
        if (distance2(hero, t) > reach * reach) continue;
        this.hurt(t, ability.hit.damage + ability.hit.ratio * hero.damage, hero);
        hero.dash = null;
        hero.dashHit = false;
        return;
      }
    }
    if (!hero.dash) hero.dashHit = false;
  }

  /** Empuja un poco a los súbditos amontonados. A los campeones no: rompería la predicción. */
  private separateMinions(): void {
    const minions: Unit[] = [];
    for (const u of this.units.values()) if (isMinion(u.kind)) minions.push(u);
    for (let i = 0; i < minions.length; i++) {
      const a = minions[i]!;
      for (let j = i + 1; j < minions.length; j++) {
        const b = minions[j]!;
        const min = a.stats.radius + b.stats.radius;
        let dx = b.x - a.x;
        let dy = b.y - a.y;
        const d2 = dx * dx + dy * dy;
        if (d2 >= min * min) continue;
        const d = Math.sqrt(d2);
        if (d < 0.01) {
          dx = 0;
          dy = 1;
        } else {
          dx /= d;
          dy /= d;
        }
        const push = (min - d) * 0.25;
        this.nudge(a, -dx * push, -dy * push);
        this.nudge(b, dx * push, dy * push);
      }
    }
  }

  private nudge(u: Unit, dx: number, dy: number): void {
    if (!this.nav.isWalkable(u.x + dx, u.y + dy)) return;
    u.x += dx;
    u.y += dy;
  }

  // ----------------------------------------------------------------- Ataques

  private attack(u: Unit): void {
    if (u.windup > 0) {
      const t = u.target;
      if (!t || !t.alive) u.windup = 0;
      else if (--u.windup === 0) this.strike(u, t);
      return;
    }
    if (!u.target || u.stats.range === 0 || u.dash || this.tick < u.attackReady) return;
    if (!this.canAttack(u, u.target) || !this.inRange(u, u.target)) return;
    const rate = isHero(u) && u.frenzyUntil > this.tick ? 1 + u.frenzy : 1;
    u.attackReady = this.tick + Math.round(ticks(u.stats.attackPeriod) / rate);
    u.windup = Math.max(1, Math.round(ticks(u.stats.windup) / rate));
  }

  private strike(u: Unit, target: Unit): void {
    u.streak = u.streakTarget === target ? u.streak + 1 : 1;
    u.streakTarget = target;

    let damage = u.damage;
    if (u.kind === Kind.Tower && isHero(target)) damage *= 1 + TOWER_RAMP * Math.min(TOWER_RAMP_MAX, u.streak - 1);
    if (u.kind === Kind.Siege && isStructure(target.kind)) damage *= SIEGE_STRUCTURE_BONUS;
    if (isHero(u)) {
      const { passive } = u.champion;
      if (passive.type === "thirdHit" && u.streak % 3 === 0) damage *= 1 + passive.ratio;
      if (passive.type === "distance") damage *= this.distanceBonus(u, u.x, u.y, target);
    }

    if (u.stats.projectileSpeed > 0) {
      this.shots.push({ source: u, target, x: u.x, y: u.y, speed: u.stats.projectileSpeed, damage });
      this.events.push({ type: "shot", source: u, target });
    } else {
      this.events.push({ type: "swing", source: u, target });
      this.hurt(target, damage, u);
    }
  }

  private distanceBonus(hero: Hero, fromX: number, fromY: number, target: Unit): number {
    const { passive } = hero.champion;
    if (passive.type !== "distance") return 1;
    const d = Math.sqrt(distance2({ x: fromX, y: fromY }, target));
    return 1 + passive.bonus * Math.min(1, d / passive.full);
  }

  private stepShots(): void {
    this.shots = this.shots.filter((s) => {
      if (!s.target.alive) return false;
      const dx = s.target.x - s.x;
      const dy = s.target.y - s.y;
      const d = Math.sqrt(dx * dx + dy * dy);
      const step = s.speed * DT;
      if (d <= step + s.target.stats.radius) {
        this.hurt(s.target, s.damage, s.source);
        return false;
      }
      s.x += (dx / d) * step;
      s.y += (dy / d) * step;
      return true;
    });
  }

  /** Las habilidades no dañan estructuras. */
  private isAbilityTarget(source: Hero, t: Unit): boolean {
    return t.alive && t.team !== source.team && !isStructure(t.kind);
  }

  private stepBolts(): void {
    this.bolts = this.bolts.filter((b) => {
      const step = Math.min(b.left, b.ability.speed * DT);
      let first: Unit | null = null;
      let firstAlong = Infinity;
      for (const t of this.units.values()) {
        if (!this.isAbilityTarget(b.source, t) || b.hit.has(t)) continue;
        // Distancia del objetivo al tramo recorrido en este paso.
        const along = Math.max(0, Math.min(step, (t.x - b.x) * b.dx + (t.y - b.y) * b.dy));
        const px = t.x - (b.x + b.dx * along);
        const py = t.y - (b.y + b.dy * along);
        const reach = b.ability.width / 2 + t.stats.radius;
        if (px * px + py * py > reach * reach) continue;
        if (b.ability.pierce) this.boltHit(b, t);
        else if (along < firstAlong) {
          firstAlong = along;
          first = t;
        }
      }
      if (first) {
        this.boltHit(b, first);
        this.endBolt(b, first.x, first.y);
        return false;
      }
      b.x += b.dx * step;
      b.y += b.dy * step;
      b.left -= step;
      if (b.left > 0) return true;
      this.endBolt(b, b.x, b.y);
      return false;
    });
  }

  private boltHit(b: Bolt, t: Unit): void {
    b.hit.add(t);
    const damage = b.ability.damage + b.ability.ratio * b.source.damage;
    this.hurt(t, damage * this.distanceBonus(b.source, b.fromX, b.fromY, t), b.source);
  }

  private endBolt(b: Bolt, x: number, y: number): void {
    this.events.push({ type: "boltEnd", id: b.id, x, y, team: b.source.team });
  }

  private stepAreas(): void {
    this.areas = this.areas.filter((a) => {
      if (a.at > this.tick) return true;
      for (const t of this.units.values()) {
        if (!this.isAbilityTarget(a.source, t)) continue;
        const reach = a.ability.radius + t.stats.radius;
        if (distance2(a, t) > reach * reach) continue;
        const { slow, root } = a.ability;
        if (slow) {
          t.slow = slow.amount;
          t.slowedUntil = this.tick + ticks(slow.duration);
        }
        if (root) {
          t.rootedUntil = this.tick + ticks(root);
          t.dash = null;
        }
        this.hurt(t, a.ability.damage + a.ability.ratio * a.source.damage, a.source);
      }
      return false;
    });
  }

  private hurt(target: Unit, raw: number, source: Unit): void {
    if (!this.live || !target.alive || this.isProtected(target)) return;
    let amount = (raw * 100) / (100 + target.stats.armor);
    const dealt = amount;
    if (target.shield > 0) {
      const absorbed = Math.min(target.shield, amount);
      target.shield -= absorbed;
      amount -= absorbed;
    }
    target.hp = Math.max(0, target.hp - amount);

    if (!isHero(source)) return;
    target.hurtBy = source;
    target.hurtAt = this.tick;
    this.events.push({ type: "damage", player: source.player, target, amount: Math.round(dealt) });
    if (isHero(target)) this.provoke(source, target);
  }

  /** Atacar a un campeón enemigo cerca de sus aliados hace que estos respondan. */
  private provoke(aggressor: Hero, victim: Hero): void {
    for (const u of this.units.values()) {
      if (u.team !== victim.team || isHero(u) || u.kind === Kind.Core) continue;
      if (u.kind === Kind.Tower ? !this.inRange(u, aggressor) : distance2(u, victim) > PROVOKE_RANGE ** 2) continue;
      u.provokedBy = aggressor;
      u.provokedUntil = this.tick + PROVOKE_TIME;
    }
  }

  // ----------------------------------------------------------- Vida y muerte

  private recover(): void {
    for (const u of this.units.values()) {
      if (u.shieldUntil <= this.tick) u.shield = 0;
      if (!isHero(u) || u.hp <= 0 || u.hp >= u.maxHp) continue;
      let heal = u.stats.regen;
      if (distance2(u, this.map.spawns[u.team][0]!) < FOUNTAIN_RADIUS ** 2) heal += u.maxHp * FOUNTAIN_HEAL;
      u.hp = Math.min(u.maxHp, u.hp + heal * DT);
    }
  }

  private bury(): void {
    for (const u of this.units.values()) {
      if (u.hp > 0) continue;
      u.alive = false;
      this.units.delete(u.id);
      if (isStructure(u.kind)) {
        this.events.push({ type: "demolished", unit: u });
        if (u.kind === Kind.Core) this.winner ??= enemyOf(u.team);
      } else if (isHero(u)) {
        const killer = u.hurtBy && this.tick - u.hurtAt <= KILL_CREDIT ? u.hurtBy : null;
        if (killer) killer.kills++;
        u.deaths++;
        const minutes = (this.tick - this.startTick) / ticks(60);
        u.respawnAt = this.tick + ticks(Math.min(RESPAWN_MAX, RESPAWN_BASE + RESPAWN_PER_MINUTE * minutes));
        this.events.push({ type: "kill", killer, victim: u });
      } else {
        this.events.push({ type: "death", unit: u });
      }
    }
  }

  private respawn(): void {
    for (const h of this.heroes.values()) {
      if (h.alive || this.tick < h.respawnAt) continue;
      const at = this.map.spawns[h.team][0]!;
      stop(h);
      Object.assign(h, {
        x: at.x, y: at.y, dash: null, hp: h.maxHp, alive: true, respawnAt: 0, ordered: null, target: null, windup: 0,
        rootedUntil: 0, slowedUntil: 0, hastedUntil: 0, frenzyUntil: 0, shield: 0, dashHit: false, hurtBy: null, streakTarget: null,
      });
      this.add(h);
    }
  }

  private spawnWaves(): void {
    const t = this.tick - this.startTick - FIRST_WAVE;
    if (t < 0 || t % WAVE_PERIOD !== 0) return;
    const scale = 1 + WAVE_GROWTH * this.wave++;
    for (const team of [Team.Indigo, Team.Bermellon]) {
      const core = this.map.structures.find((s) => s.kind === "core" && s.team === team)!;
      const dir = team === Team.Indigo ? 1 : -1;
      const front = core.x + dir * 420;
      const place = (kind: Parameters<World["spawnMinion"]>[0], row: number, col: number) =>
        this.spawnMinion(kind, team, front - dir * row * 70, core.y + dir * (col - 1) * 70, scale);
      for (let i = 0; i < 3; i++) {
        place(Kind.Melee, 0, i);
        place(Kind.Ranged, 2, i);
      }
      if (this.wave % SIEGE_EVERY === 0) place(Kind.Siege, 1, 1);
    }
  }

  // ------------------------------------------------------------------ Visión

  private look(): void {
    for (const team of [Team.Indigo, Team.Bermellon]) {
      const seen = this.seen[team];
      seen.clear();
      for (const u of this.units.values()) if (u.team !== team && (isStructure(u.kind) || this.isSpotted(u, team))) seen.add(u);
    }
  }

  private isSpotted(u: Unit, by: Team): boolean {
    for (const v of this.units.values()) {
      if (v.team !== by) continue;
      const r = v.stats.vision;
      if (distance2(u, v) <= r * r && this.sight.lineOfSight(v.x, v.y, u.x, u.y)) return true;
    }
    return false;
  }
}
