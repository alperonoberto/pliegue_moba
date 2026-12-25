import type { Slot } from "./champions.ts";
import { DT, enemyOf, Team, ticks } from "./constants.ts";
import { isMinion, isStructure, Kind } from "./stats.ts";
import { distance2, isHero, type Hero, type Unit } from "./unit.ts";
import type { MoveOrder, World } from "./world.ts";

export const Difficulty = { Easy: 0, Normal: 1 } as const;
export type Difficulty = (typeof Difficulty)[keyof typeof Difficulty];

interface Skill {
  /** Tiempo entre decisiones, en segundos. */
  readonly reaction: number;
  /** Error al apuntar, en unidades de mundo. */
  readonly aimError: number;
  /** Probabilidad de usar una habilidad disponible en cada decisión. */
  readonly casting: number;
  /** Fuerza relativa que exige para pelear: por debajo de 1 es imprudente. */
  readonly caution: number;
}

const SKILLS: Record<Difficulty, Skill> = {
  [Difficulty.Easy]: { reaction: 0.6, aimError: 130, casting: 0.2, caution: 0.75 },
  [Difficulty.Normal]: { reaction: 0.25, aimError: 45, casting: 0.7, caution: 0.95 },
};

const RETREAT_HP = 0.28;
const RETURN_HP = 0.9;
const FIGHT_RANGE = 950;
/** Margen para no pisar el alcance de un tintero enemigo. */
const TOWER_MARGIN = 90;

interface Sighting {
  x: number;
  y: number;
  tick: number;
  vx: number;
  vy: number;
}

const dist = (a: { x: number; y: number }, b: { x: number; y: number }): number => Math.sqrt(distance2(a, b));

/**
 * Jugador automático. Da órdenes como una persona, a través de `World.command`, y solo tiene en
 * cuenta a los enemigos que su equipo ve.
 *
 * `rand` se recibe de fuera para que las partidas simuladas se puedan repetir.
 */
export class Bot {
  private nextThink = 0;
  private healing = false;
  /** Última orden de movimiento, para no repetirla. */
  private last = "";
  private readonly sightings = new Map<Unit, Sighting>();
  /** Desvío propio, para que varios bots no caminen uno encima de otro. */
  private readonly lane: number;

  constructor(private readonly player: string, public difficulty: Difficulty, private readonly rand: () => number) {
    this.lane = (rand() - 0.5) * 320;
  }

  think(world: World): void {
    const me = world.heroes.get(this.player);
    if (!me?.alive) {
      this.last = "";
      this.healing = false;
      return;
    }
    if (world.tick < this.nextThink) return;
    const skill = SKILLS[this.difficulty];
    this.nextThink = world.tick + Math.max(1, Math.round(ticks(skill.reaction) * (0.7 + 0.6 * this.rand())));
    this.decide(world, me, skill);
  }

  private decide(world: World, me: Hero, skill: Skill): void {
    const home = world.map.spawns[me.team][0]!;
    const forward = me.team === Team.Indigo ? 1 : -1;

    const foes: Hero[] = [];
    let mates = 0;
    let prey: Unit | null = null;
    let preyScore = Infinity;
    let building: Unit | null = null;
    let front: Unit | null = null;
    let danger: Unit | null = null;

    for (const u of world.units.values()) {
      if (u.team === me.team) {
        if (u !== me && isHero(u) && dist(u, me) < 700) mates += u.hp / u.maxHp;
        if (isMinion(u.kind) && (!front || (u.x - front.x) * forward > 0)) front = u;
        continue;
      }
      if (!world.canSee(me.team, u)) continue;
      const d = dist(u, me);
      if (isHero(u)) {
        this.observe(u, world.tick);
        if (d < FIGHT_RANGE) foes.push(u);
      } else if (isMinion(u.kind)) {
        // Prefiere rematar: es lo que haría una persona.
        const score = d + u.hp * 0.6;
        if (d < 900 && score < preyScore) {
          preyScore = score;
          prey = u;
        }
      } else {
        if (u.kind === Kind.Tower && d < u.stats.range + me.stats.radius + TOWER_MARGIN) danger = u;
        if (!world.isProtected(u) && (!building || d < dist(building, me))) building = u;
      }
    }

    const hp = me.hp / me.maxHp;
    foes.sort((a, b) => dist(a, me) - dist(b, me) || a.id - b.id);
    const threat = foes.reduce((n, f) => n + f.hp / f.maxHp, 0);

    if (hp < RETREAT_HP || (hp < 0.45 && threat > hp + mates)) this.healing = true;
    else if (hp > RETURN_HP) this.healing = false;
    if (this.healing) {
      this.escape(world, me, home, foes, skill);
      return;
    }

    // Bajo un tintero solo se está con súbditos que reciban los disparos.
    if (danger && (danger.target === me || this.shield(world, me.team, danger) < 2)) {
      this.move(world, me, danger.x - forward * (danger.stats.range + 260), me.y);
      return;
    }

    const foe = foes.find((f) => !this.guarded(world, f, me));
    if (foe && hp + mates >= threat * skill.caution) {
      this.fight(world, me, foe, foes, skill);
      return;
    }
    if (foe && dist(foe, me) < foe.stats.range + 200) {
      // En inferioridad: se aparta, pero castiga de lejos si puede.
      this.useAbilities(world, me, foe, foes, skill, false);
      this.move(world, me, me.x - forward * 400, me.y);
      return;
    }

    if (building && dist(building, me) < 900 && this.shield(world, me.team, building) >= 2) {
      this.attack(world, me, building);
      return;
    }
    if (prey && !this.guarded(world, prey, me)) {
      if (this.rand() < skill.casting * 0.35) this.clearWave(world, me, prey, skill);
      this.attack(world, me, prey);
      return;
    }
    this.advance(world, me, front, forward);
  }

  // ------------------------------------------------------------- Situaciones

  private fight(world: World, me: Hero, foe: Hero, foes: Hero[], skill: Skill): void {
    if (this.useAbilities(world, me, foe, foes, skill, true)) return;
    const d = dist(me, foe);
    const reach = me.stats.range + foe.stats.radius;
    // A distancia, retrocede entre disparo y disparo si el rival se acerca más de la cuenta.
    if (me.stats.projectileSpeed > 0 && foe.stats.range < me.stats.range && d < reach * 0.6 && me.windup === 0 && me.attackReady > world.tick + 6) {
      const k = 220 / Math.max(1, d);
      this.move(world, me, me.x + (me.x - foe.x) * k, me.y + (me.y - foe.y) * k);
      return;
    }
    this.attack(world, me, foe);
  }

  private escape(world: World, me: Hero, home: { x: number; y: number }, foes: Hero[], skill: Skill): void {
    const chased = foes.some((f) => dist(f, me) < 550);
    if (chased && this.rand() < skill.casting) {
      for (const slot of [0, 1, 2, 3] as const) {
        const ability = me.champion.abilities[slot];
        if (!this.ready(world, me, slot)) continue;
        if (ability.type === "buff") world.command(this.player, { type: "cast", slot, x: me.x, y: me.y });
        if (ability.type === "dash" && me.rootedUntil <= world.tick) {
          this.order(world, me, { type: "dash", seq: 0, slot, x: home.x, y: home.y });
          return;
        }
      }
    }
    this.move(world, me, home.x, home.y);
  }

  /** Avanza tras sus súbditos; sin ellos, espera junto a su tintero más adelantado. */
  private advance(world: World, me: Hero, front: Unit | null, forward: number): void {
    if (front && (front.x - me.x) * forward > -300) {
      const back = me.stats.projectileSpeed > 0 ? 260 : 60;
      this.move(world, me, front.x - forward * back, front.y + this.lane);
      return;
    }
    let post: Unit | null = null;
    for (const u of world.units.values())
      if (u.team === me.team && isStructure(u.kind) && (!post || (u.x - post.x) * forward > 0)) post = u;
    if (post) this.move(world, me, post.x + forward * 60, 1000 + this.lane);
  }

  // -------------------------------------------------------------- Habilidades

  /** Lanza como mucho una habilidad. Devuelve si ha sido un salto, que ya decide el movimiento. */
  private useAbilities(world: World, me: Hero, foe: Hero, foes: Hero[], skill: Skill, commit: boolean): boolean {
    if (this.rand() > skill.casting) return false;
    const d = dist(me, foe);
    for (const slot of [3, 0, 2, 1] as const) {
      if (!this.ready(world, me, slot)) continue;
      const ability = me.champion.abilities[slot];
      // La definitiva se guarda para rematar o para pillar a varios.
      if (slot === 3 && foe.hp > foe.maxHp * 0.6 && foes.length < 2) continue;
      switch (ability.type) {
        case "projectile": {
          if (d > ability.range * 0.9 || (!ability.pierce && this.blocked(world, me, foe, ability.width))) continue;
          this.castAt(world, me, slot, foe, d / ability.speed, skill);
          return false;
        }
        case "area": {
          if (d > ability.range + ability.radius * 0.6) continue;
          this.castAt(world, me, slot, foe, ability.delay, skill);
          return false;
        }
        case "buff":
          if (!commit || d > me.stats.range + 250) continue;
          world.command(this.player, { type: "cast", slot, x: foe.x, y: foe.y });
          return false;
        case "dash":
          // Solo salta hacia el rival quien pega de cerca, y si aún no lo tiene a tiro.
          if (!commit || !ability.hit || d < me.stats.range + 120 || d > ability.distance + 60) continue;
          if (me.rootedUntil > world.tick) continue;
          this.order(world, me, { type: "dash", seq: 0, slot, ...this.lead(foe, 0.2, skill) });
          return true;
      }
    }
    return false;
  }

  private clearWave(world: World, me: Hero, prey: Unit, skill: Skill): void {
    if (!this.ready(world, me, 0)) return;
    const ability = me.champion.abilities[0];
    const reach = ability.type === "projectile" ? ability.range : ability.type === "area" ? ability.range + ability.radius * 0.5 : 0;
    if (dist(me, prey) < reach) this.castAt(world, me, 0, prey, 0, skill);
  }

  private castAt(world: World, me: Hero, slot: Slot, target: Unit, delay: number, skill: Skill): void {
    world.command(me.player, { type: "cast", slot, ...this.lead(target, delay, skill) });
  }

  private ready(world: World, me: Hero, slot: Slot): boolean {
    return me.ready[slot] <= world.tick;
  }

  /** Dónde estará el objetivo dentro de `delay` segundos, según cómo se le ha visto moverse, más el error de puntería. */
  private lead(target: Unit, delay: number, skill: Skill): { x: number; y: number } {
    const s = this.sightings.get(target);
    const error = () => (this.rand() + this.rand() - 1) * skill.aimError;
    return { x: target.x + (s?.vx ?? 0) * delay + error(), y: target.y + (s?.vy ?? 0) * delay + error() };
  }

  private observe(foe: Hero, tick: number): void {
    const s = this.sightings.get(foe);
    const seconds = s ? (tick - s.tick) * DT : 0;
    const fresh = seconds > 0 && seconds < 1.5;
    this.sightings.set(foe, {
      x: foe.x, y: foe.y, tick,
      vx: fresh ? (foe.x - s!.x) / seconds : 0,
      vy: fresh ? (foe.y - s!.y) / seconds : 0,
    });
  }

  /** ¿Hay un súbdito enemigo que pararía el proyectil? */
  private blocked(world: World, me: Hero, foe: Hero, width: number): boolean {
    const d = dist(me, foe);
    const dx = (foe.x - me.x) / d;
    const dy = (foe.y - me.y) / d;
    for (const u of world.units.values()) {
      if (u.team === me.team || !isMinion(u.kind)) continue;
      const along = (u.x - me.x) * dx + (u.y - me.y) * dy;
      if (along < 0 || along > d) continue;
      const side = Math.abs((u.x - me.x) * dy - (u.y - me.y) * dx);
      if (side < width / 2 + u.stats.radius) return true;
    }
    return false;
  }

  // ------------------------------------------------------------------ Terreno

  /** Súbditos de un equipo al alcance de una estructura enemiga. */
  private shield(world: World, team: Team, building: Unit): number {
    if (building.stats.range === 0) return 2;
    let n = 0;
    for (const u of world.units.values())
      if (u.team === team && isMinion(u.kind) && dist(u, building) < building.stats.range + u.stats.radius) n++;
    return n;
  }

  /** ¿Atacarlo obligaría a meterse bajo un tintero enemigo? */
  private guarded(world: World, target: Unit, me: Hero): boolean {
    for (const u of world.units.values()) {
      if (u.kind !== Kind.Tower || u.team !== enemyOf(me.team)) continue;
      const d = dist(target, u);
      if (d < u.stats.range + me.stats.radius - me.stats.range * 0.8 && this.shield(world, me.team, u) < 2) return true;
    }
    return false;
  }

  // ------------------------------------------------------------------ Órdenes

  private move(world: World, me: Hero, x: number, y: number): void {
    const cx = Math.max(100, Math.min(world.map.width - 100, x));
    const cy = Math.max(100, Math.min(world.map.height - 100, y));
    if (dist(me, { x: cx, y: cy }) < 30) return;
    this.order(world, me, { type: "move", seq: 0, x: cx, y: cy });
  }

  private attack(world: World, me: Hero, target: Unit): void {
    if (me.ordered === target) return;
    this.order(world, me, { type: "attack", seq: 0, target: target.id });
  }

  private order(world: World, me: Hero, order: MoveOrder): void {
    const key =
      order.type === "move" ? `m${Math.round(order.x / 60)},${Math.round(order.y / 60)}` : order.type === "attack" ? `a${order.target}` : "";
    if (key && key === this.last && (me.ordered !== null || me.leg < me.path.length)) return;
    this.last = key;
    world.command(me.player, { ...order, seq: me.ackSeq + 1 });
  }
}
