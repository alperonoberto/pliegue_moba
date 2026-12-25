import { DASH_SPEED } from "./constants.ts";
import type { Point } from "./map.ts";
import type { NavGrid } from "./nav.ts";

/** Lo mínimo para mover algo. El servidor y la predicción del cliente usan este mismo código. */
export interface Body {
  x: number;
  y: number;
  /** Velocidad efectiva, con ralentizaciones y mejoras ya aplicadas. */
  speed: number;
  /** Puntos de paso pendientes: [x, y, x, y, ...]. */
  path: number[];
  /** Índice del siguiente punto de paso dentro de `path`. */
  leg: number;
  /** Final del salto en curso. Mientras salta no sigue la ruta. */
  dash: Point | null;
}

/** Si el objetivo se aleja más que esto del final de la ruta, se calcula otra. */
const REPATH_DISTANCE = 40;

export function createBody(x: number, y: number, speed: number): Body {
  return { x, y, speed, path: [], leg: 0, dash: null };
}

export function isMoving(b: Body): boolean {
  return b.dash !== null || b.leg < b.path.length;
}

/** Durante un salto, la ruta nueva empieza donde se va a aterrizar. */
export function moveTo(b: Body, nav: NavGrid, x: number, y: number): void {
  const from = b.dash ?? b;
  b.path = nav.findPath(from.x, from.y, x, y);
  b.leg = 0;
}

export function stop(b: Body): void {
  b.path.length = 0;
  b.leg = 0;
}

/** Persigue un punto hasta tenerlo a `reach` o menos. Devuelve si ya lo tiene a esa distancia. */
export function chase(b: Body, nav: NavGrid, x: number, y: number, reach: number): boolean {
  if (b.dash) return false;
  const dx = x - b.x;
  const dy = y - b.y;
  if (dx * dx + dy * dy <= reach * reach) {
    stop(b);
    return true;
  }
  const n = b.path.length;
  if (b.leg < n) {
    // Los destinos no transitables (una torre) ya se ajustaron al calcular la ruta.
    const goal = nav.nearestWalkable(x, y);
    const gx = goal.x - b.path[n - 2]!;
    const gy = goal.y - b.path[n - 1]!;
    if (gx * gx + gy * gy <= REPATH_DISTANCE * REPATH_DISTANCE) return false;
  }
  moveTo(b, nav, x, y);
  return false;
}

/** Salta hacia (x, y), como mucho `distance` y sin atravesar muros. */
export function startDash(b: Body, nav: NavGrid, x: number, y: number, distance: number): void {
  stop(b);
  const dx = x - b.x;
  const dy = y - b.y;
  const len = Math.sqrt(dx * dx + dy * dy);
  if (len < 1) return;
  for (let d = Math.min(len, distance); d > 0; d -= 20) {
    const tx = b.x + (dx / len) * d;
    const ty = b.y + (dy / len) * d;
    if (nav.lineOfSight(b.x, b.y, tx, ty)) {
      b.dash = { x: tx, y: ty };
      return;
    }
  }
}

/** Avanza el cuerpo `dt` segundos por su ruta, repartiendo el paso entre varios tramos si hace falta. */
export function stepBody(b: Body, dt: number): void {
  if (b.dash) {
    const dx = b.dash.x - b.x;
    const dy = b.dash.y - b.y;
    const dist = Math.sqrt(dx * dx + dy * dy);
    const step = DASH_SPEED * dt;
    if (dist <= step) {
      b.x = b.dash.x;
      b.y = b.dash.y;
      b.dash = null;
    } else {
      b.x += (dx / dist) * step;
      b.y += (dy / dist) * step;
    }
    return;
  }
  let left = b.speed * dt;
  while (left > 0 && b.leg < b.path.length) {
    const tx = b.path[b.leg]!;
    const ty = b.path[b.leg + 1]!;
    const dx = tx - b.x;
    const dy = ty - b.y;
    const dist = Math.sqrt(dx * dx + dy * dy);
    if (dist <= left) {
      b.x = tx;
      b.y = ty;
      b.leg += 2;
      left -= dist;
    } else {
      b.x += (dx / dist) * left;
      b.y += (dy / dist) * left;
      left = 0;
    }
  }
}
