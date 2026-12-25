/** Pasos de simulación por segundo. Cliente y servidor deben usar el mismo valor. */
export const TICK_RATE = 30;
/** Duración de un paso, en segundos. */
export const DT = 1 / TICK_RATE;
/** Duración de un paso, en milisegundos. */
export const DT_MS = 1000 / TICK_RATE;
/** Convierte segundos en un número entero de pasos. */
export const ticks = (seconds: number): number => Math.round(seconds * TICK_RATE);

/** Radio de colisión de un campeón, en unidades de mundo. */
export const HERO_RADIUS = 40;
/** Velocidad de los desplazamientos (habilidades de salto), en unidades por segundo. */
export const DASH_SPEED = 1300;

export const Team = { Indigo: 0, Bermellon: 1 } as const;
export type Team = (typeof Team)[keyof typeof Team];
export const enemyOf = (team: Team): Team => (team === Team.Indigo ? Team.Bermellon : Team.Indigo);
