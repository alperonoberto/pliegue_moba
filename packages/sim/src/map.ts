import { Team } from "./constants.ts";

export interface Point {
  readonly x: number;
  readonly y: number;
}

export interface Rect extends Point {
  readonly w: number;
  readonly h: number;
}

export interface StructureSpot extends Point {
  readonly kind: "tower" | "core";
  readonly team: Team;
  /** Orden de derribo: cada estructura es invulnerable hasta que cae la anterior. */
  readonly order: number;
  /** Lado de la base cuadrada que bloquea el paso. Sigue ahí, como escombros, tras el derribo. */
  readonly size: number;
}

export interface GameMap {
  readonly width: number;
  readonly height: number;
  readonly walls: readonly Rect[];
  readonly structures: readonly StructureSpot[];
  readonly spawns: Readonly<Record<Team, readonly Point[]>>;
}

const WIDTH = 5600;
const HEIGHT = 2000;

/** Refleja por el centro del mapa para que ambos equipos jueguen en igualdad. */
const mirrorPoint = <T extends Point>(p: T): T => ({ ...p, x: WIDTH - p.x, y: HEIGHT - p.y });
const mirrorRect = (r: Rect): Rect => ({ x: WIDTH - r.x - r.w, y: HEIGHT - r.y - r.h, w: r.w, h: r.h });

const walls: Rect[] = [
  { x: 1120, y: 480, w: 640, h: 120 },
  { x: 2080, y: 440, w: 480, h: 160 },
  { x: 1080, y: 0, w: 80, h: 200 },
  { x: 1840, y: 120, w: 120, h: 160 },
  { x: 1120, y: 1400, w: 480, h: 120 },
  { x: 1920, y: 1400, w: 560, h: 120 },
  { x: 1680, y: 1680, w: 120, h: 200 },
];

const structures: StructureSpot[] = [
  { kind: "tower", team: Team.Indigo, order: 0, x: 2000, y: 840, size: 80 },
  { kind: "tower", team: Team.Indigo, order: 1, x: 1240, y: 840, size: 80 },
  { kind: "core", team: Team.Indigo, order: 2, x: 760, y: 1000, size: 240 },
];

const spawns: Point[] = [
  { x: 300, y: 1000 },
  { x: 300, y: 860 },
  { x: 300, y: 1140 },
];

/** Una calle con pasos laterales. El mapa 3v3 definitivo llega en la fase 3. */
export const MAP: GameMap = {
  width: WIDTH,
  height: HEIGHT,
  walls: [...walls, ...walls.map(mirrorRect)],
  structures: [...structures, ...structures.map((s) => ({ ...mirrorPoint(s), team: Team.Bermellon }))],
  spawns: { [Team.Indigo]: spawns, [Team.Bermellon]: spawns.map(mirrorPoint) },
};

/** Muros más las bases de las estructuras: todo lo que bloquea el paso. */
export function obstacles(map: GameMap): Rect[] {
  return [...map.walls, ...map.structures.map((s) => ({ x: s.x - s.size / 2, y: s.y - s.size / 2, w: s.size, h: s.size }))];
}
