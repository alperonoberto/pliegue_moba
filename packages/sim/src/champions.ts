import { heroStats, type Stats } from "./stats.ts";

export const SLOTS = ["Q", "W", "E", "R"] as const;
export type Slot = 0 | 1 | 2 | 3;

interface Slow {
  /** Fracción de velocidad que se pierde. */
  readonly amount: number;
  readonly duration: number;
}

interface Base {
  readonly name: string;
  readonly description: string;
  /** Segundos. */
  readonly cooldown: number;
}

interface Damage {
  readonly damage: number;
  /** Parte del daño de ataque que se suma. */
  readonly ratio: number;
}

/** Proyectil en línea recta. */
export interface ProjectileAbility extends Base, Damage {
  readonly type: "projectile";
  readonly range: number;
  readonly width: number;
  readonly speed: number;
  /** Si atraviesa a los enemigos en vez de pararse en el primero. */
  readonly pierce: boolean;
}

/** Salto. Si tiene daño, golpea al primer enemigo y se detiene. */
export interface DashAbility extends Base {
  readonly type: "dash";
  readonly distance: number;
  readonly hit?: Damage & { readonly width: number };
}

/** Golpe en un círculo tras un breve aviso. */
export interface AreaAbility extends Base, Damage {
  readonly type: "area";
  readonly range: number;
  /** Si es verdadero, cae siempre a la distancia máxima: es un golpe hacia delante. */
  readonly fixedRange?: boolean;
  readonly radius: number;
  readonly delay: number;
  readonly slow?: Slow;
  /** Segundos que deja clavado al suelo. */
  readonly root?: number;
}

/** Mejora sobre uno mismo. */
export interface BuffAbility extends Base {
  readonly type: "buff";
  readonly duration: number;
  readonly moveSpeed?: number;
  readonly attackSpeed?: number;
  readonly shield?: number;
}

export type Ability = ProjectileAbility | DashAbility | AreaAbility | BuffAbility;

export type Passive = { readonly name: string; readonly description: string } & (
  | { readonly type: "distance"; readonly bonus: number; readonly full: number }
  | { readonly type: "thirdHit"; readonly ratio: number }
);

export interface Champion {
  readonly name: string;
  readonly role: string;
  readonly summary: string;
  readonly stats: Stats;
  readonly passive: Passive;
  readonly abilities: readonly [Ability, Ability, Ability, Ability];
}

export const DARDO = 0;
export const GRAPA = 1;

/** El índice en esta lista es el identificador que viaja por la red: añade los nuevos al final. */
export const CHAMPIONS: readonly Champion[] = [
  {
    name: "Dardo",
    role: "Tirador",
    summary: "Avión de papel. Pega más cuanto más lejos está.",
    stats: heroStats({
      hp: 600, regen: 2, damage: 60, armor: 20, speed: 340, range: 520,
      attackPeriod: 1.25, windup: 0.22, projectileSpeed: 1700,
    }),
    passive: {
      type: "distance", bonus: 0.3, full: 600,
      name: "Planeo", description: "Hasta un 30 % más de daño cuanto más lejos esté el objetivo.",
    },
    abilities: [
      {
        type: "projectile", name: "Vuelo recto", cooldown: 5, damage: 60, ratio: 0.8,
        range: 1100, width: 70, speed: 1500, pierce: false,
        description: "Lanza un avión en línea recta que daña al primer enemigo que toca.",
      },
      {
        type: "buff", name: "Viento de cola", cooldown: 13, duration: 3, moveSpeed: 0.3, attackSpeed: 0.5,
        description: "Durante 3 s se mueve un 30 % más rápido y ataca un 50 % más deprisa.",
      },
      {
        type: "dash", name: "Pliegue rápido", cooldown: 12, distance: 380,
        description: "Salta hacia el cursor.",
      },
      {
        type: "projectile", name: "Pliego gigante", cooldown: 50, damage: 200, ratio: 1,
        range: 3000, width: 200, speed: 1300, pierce: true,
        description: "Un avión enorme que cruza medio mapa y atraviesa a todos los enemigos.",
      },
    ],
  },
  {
    name: "Grapa",
    role: "Luchador",
    summary: "Grapadora. Salta encima y clava a los enemigos al suelo.",
    stats: heroStats({
      hp: 780, regen: 4, damage: 64, armor: 35, speed: 350, range: 130,
      attackPeriod: 1.3, windup: 0.25, projectileSpeed: 0,
    }),
    passive: {
      type: "thirdHit", ratio: 0.8,
      name: "Tres grapas", description: "Cada tercer ataque seguido al mismo objetivo hace un 80 % más de daño.",
    },
    abilities: [
      {
        type: "area", name: "Grapazo", cooldown: 5, damage: 65, ratio: 0.7,
        range: 170, fixedRange: true, radius: 170, delay: 0.2, slow: { amount: 0.35, duration: 1.5 },
        description: "Golpea hacia delante, daña y ralentiza un 35 % durante 1,5 s.",
      },
      {
        type: "buff", name: "Tapa de acero", cooldown: 13, duration: 3, shield: 180,
        description: "Un escudo que absorbe 180 de daño durante 3 s.",
      },
      {
        type: "dash", name: "Salto de muelle", cooldown: 11, distance: 480,
        hit: { damage: 50, ratio: 0.5, width: 100 },
        description: "Salta hacia el cursor y golpea al primer enemigo que encuentra.",
      },
      {
        type: "area", name: "Clavado", cooldown: 50, damage: 160, ratio: 0.8,
        range: 650, radius: 230, delay: 0.6, root: 1.5,
        description: "Tras un aviso, clava al suelo durante 1,5 s a los enemigos de la zona.",
      },
    ],
  },
];
