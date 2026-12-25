import { Team } from "@pliegue/sim";

export const PAPER = 0xf3ecdc;
export const LANE = 0xeadfc6;
export const GRID = 0xdfd5be;
export const PENCIL = 0x8c836f;
export const DESK = 0xc9b899;
export const WALL_TOP = 0xdcc49a;
export const WALL_FOLD = 0xf0e1c2;
export const WALL_SIDE = 0xa88d5f;
export const RUBBLE = 0xb9ae98;
export const INK = 0x2b2620;
/** Velo de las zonas sin visión: el dibujo queda a lápiz, sin color. */
export const FOG = [188, 183, 172] as const;

/** Tres tonos por equipo: cara iluminada, media y en sombra del papel plegado. */
export const TEAM_COLORS: Record<Team, { light: number; mid: number; dark: number }> = {
  [Team.Indigo]: { light: 0x7d92e8, mid: 0x4a63c9, dark: 0x2a3b8f },
  [Team.Bermellon]: { light: 0xf58a6b, mid: 0xdd4f35, dark: 0x9e2c1b },
};
