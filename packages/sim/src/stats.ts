import { HERO_RADIUS } from "./constants.ts";

export const Kind = { Hero: 0, Melee: 1, Ranged: 2, Siege: 3, Tower: 4, Core: 5 } as const;
export type Kind = (typeof Kind)[keyof typeof Kind];

/** Tiempos en segundos y distancias en unidades de mundo. */
export interface Stats {
  readonly radius: number;
  readonly hp: number;
  /** Vida recuperada por segundo. */
  readonly regen: number;
  readonly damage: number;
  /** Con 100 de armadura se recibe la mitad del daño. */
  readonly armor: number;
  readonly speed: number;
  /** Alcance hasta el borde del objetivo. 0 si no ataca. */
  readonly range: number;
  readonly attackPeriod: number;
  /** Tiempo desde que empieza el ataque hasta que sale el golpe. */
  readonly windup: number;
  /** 0 si golpea cuerpo a cuerpo. */
  readonly projectileSpeed: number;
  readonly vision: number;
}

export const isMinion = (k: Kind): boolean => k === Kind.Melee || k === Kind.Ranged || k === Kind.Siege;
export const isStructure = (k: Kind): boolean => k === Kind.Tower || k === Kind.Core;

export const HERO_VISION = 1100;

export const UNIT_STATS: Record<Exclude<Kind, typeof Kind.Hero>, Stats> = {
  [Kind.Melee]: {
    radius: 26, hp: 460, regen: 0, damage: 14, armor: 0, speed: 325, range: 90,
    attackPeriod: 1.25, windup: 0.35, projectileSpeed: 0, vision: 800,
  },
  [Kind.Ranged]: {
    radius: 24, hp: 290, regen: 0, damage: 24, armor: 0, speed: 325, range: 480,
    attackPeriod: 1.6, windup: 0.4, projectileSpeed: 900, vision: 800,
  },
  [Kind.Siege]: {
    radius: 34, hp: 820, regen: 0, damage: 48, armor: 20, speed: 325, range: 600,
    attackPeriod: 2.2, windup: 0.6, projectileSpeed: 1000, vision: 800,
  },
  [Kind.Tower]: {
    radius: 55, hp: 2200, regen: 0, damage: 150, armor: 45, speed: 0, range: 750,
    attackPeriod: 1, windup: 0.15, projectileSpeed: 1300, vision: 1000,
  },
  [Kind.Core]: {
    radius: 130, hp: 2800, regen: 0, damage: 0, armor: 35, speed: 0, range: 0,
    attackPeriod: 1, windup: 0, projectileSpeed: 0, vision: 1000,
  },
};

/** Los cañones de cartulina están para derribar tinteros. */
export const SIEGE_STRUCTURE_BONUS = 1.6;

export const heroStats = (s: Omit<Stats, "radius" | "vision">): Stats => ({ ...s, radius: HERO_RADIUS, vision: HERO_VISION });
