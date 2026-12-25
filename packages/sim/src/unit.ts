import { createBody, type Body } from "./body.ts";
import { CHAMPIONS, type Champion } from "./champions.ts";
import type { Team } from "./constants.ts";
import { Kind, UNIT_STATS, type Stats } from "./stats.ts";

export interface Unit extends Body {
  readonly id: number;
  readonly kind: Kind;
  readonly team: Team;
  readonly stats: Stats;
  readonly maxHp: number;
  readonly damage: number;
  hp: number;
  alive: boolean;
  target: Unit | null;
  /** Pasos que faltan para que salga el golpe; 0 si no está atacando. */
  windup: number;
  /** Tick a partir del cual puede volver a atacar. */
  attackReady: number;
  rootedUntil: number;
  slowedUntil: number;
  slow: number;
  shield: number;
  shieldUntil: number;
  /** Orden de derribo de las estructuras. */
  readonly order: number;
  /** Golpes seguidos al mismo objetivo: pasiva de Grapa y torres. */
  streak: number;
  streakTarget: Unit | null;
  /** Último campeón que le hizo daño, para repartir las bajas. */
  hurtBy: Hero | null;
  hurtAt: number;
  /** Enemigo al que ayudar a castigar por atacar a un aliado, y hasta cuándo. */
  provokedBy: Hero | null;
  provokedUntil: number;
}

export interface Hero extends Unit {
  readonly kind: typeof Kind.Hero;
  readonly player: string;
  readonly championId: number;
  readonly champion: Champion;
  /** Objetivo de una orden expresa de ataque: lo persigue. Los automáticos no se persiguen. */
  ordered: Unit | null;
  /** Tick en que cada habilidad vuelve a estar lista. */
  readonly ready: [number, number, number, number];
  hastedUntil: number;
  haste: number;
  frenzyUntil: number;
  frenzy: number;
  /** Habilidad de salto en curso que aún puede golpear. */
  dashHit: boolean;
  /** Tick de reaparición; 0 si está vivo. */
  respawnAt: number;
  kills: number;
  deaths: number;
  /** Última orden aplicada y tick en el que estaba el mundo al aplicarla. */
  ackSeq: number;
  ackTick: number;
}

export function createUnit(id: number, kind: Kind, team: Team, x: number, y: number, stats: Stats, scale = 1, order = 0): Unit {
  const maxHp = Math.round(stats.hp * scale);
  return {
    ...createBody(x, y, stats.speed),
    id, kind, team, stats, maxHp, order,
    damage: stats.damage * scale,
    hp: maxHp,
    alive: true,
    target: null,
    windup: 0,
    attackReady: 0,
    rootedUntil: 0,
    slowedUntil: 0,
    slow: 0,
    shield: 0,
    shieldUntil: 0,
    streak: 0,
    streakTarget: null,
    hurtBy: null,
    hurtAt: 0,
    provokedBy: null,
    provokedUntil: 0,
  };
}

export function createHero(id: number, player: string, championId: number, team: Team, x: number, y: number): Hero {
  const champion = CHAMPIONS[championId]!;
  return Object.assign(createUnit(id, Kind.Hero, team, x, y, champion.stats), {
    kind: Kind.Hero,
    player, championId, champion,
    ordered: null,
    ready: [0, 0, 0, 0] as [number, number, number, number],
    hastedUntil: 0,
    haste: 0,
    frenzyUntil: 0,
    frenzy: 0,
    dashHit: false,
    respawnAt: 0,
    kills: 0,
    deaths: 0,
    ackSeq: 0,
    ackTick: 0,
  });
}

export const isHero = (u: Unit): u is Hero => u.kind === Kind.Hero;
export const statsOf = (kind: Exclude<Kind, typeof Kind.Hero>): Stats => UNIT_STATS[kind];

export const distance2 = (a: { x: number; y: number }, b: { x: number; y: number }): number => {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return dx * dx + dy * dy;
};
