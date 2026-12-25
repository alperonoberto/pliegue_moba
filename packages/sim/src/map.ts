import { Team } from "./constants.ts";

export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export interface GameMap {
  readonly width: number;
  readonly height: number;
  readonly walls: readonly Rect[];
  readonly spawns: Readonly<Record<Team, readonly { x: number; y: number }[]>>;
}

const WIDTH = 4800;
const HEIGHT = 3200;

/** Refleja un muro por el centro del mapa para que ambos equipos jueguen en igualdad. */
const mirror = (r: Rect): Rect => ({ x: WIDTH - r.x - r.w, y: HEIGHT - r.y - r.h, w: r.w, h: r.h });

const half: Rect[] = [
  { x: 1000, y: 640, w: 840, h: 160 },
  { x: 1000, y: 800, w: 160, h: 480 },
  { x: 1640, y: 1240, w: 200, h: 720 },
  { x: 640, y: 1800, w: 480, h: 160 },
  { x: 1120, y: 2440, w: 960, h: 160 },
];

const indigoSpawns = [
  { x: 360, y: 2700 },
  { x: 500, y: 2800 },
  { x: 360, y: 2900 },
];

/** Mapa de pruebas de la fase 0. El mapa 3v3 definitivo llega en la fase 3. */
export const TEST_MAP: GameMap = {
  width: WIDTH,
  height: HEIGHT,
  walls: [...half, ...half.map(mirror), { x: 2320, y: 1520, w: 160, h: 160 }],
  spawns: {
    [Team.Indigo]: indigoSpawns,
    [Team.Bermellon]: indigoSpawns.map((s) => ({ x: WIDTH - s.x, y: HEIGHT - s.y })),
  },
};
