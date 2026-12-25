/** Pasos de simulación por segundo. Cliente y servidor deben usar el mismo valor. */
export const TICK_RATE = 30;
/** Duración de un paso, en segundos. */
export const DT = 1 / TICK_RATE;
/** Duración de un paso, en milisegundos. */
export const DT_MS = 1000 / TICK_RATE;

/** Radio de colisión de un campeón, en unidades de mundo. */
export const HERO_RADIUS = 40;
/** Velocidad base de un campeón, en unidades por segundo. */
export const HERO_SPEED = 350;

export const Team = { Indigo: 0, Bermellon: 1 } as const;
export type Team = (typeof Team)[keyof typeof Team];
