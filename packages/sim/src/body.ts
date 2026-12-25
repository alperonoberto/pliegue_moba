import type { NavGrid } from "./nav.ts";

/** Lo mínimo para mover algo. El servidor y la predicción del cliente usan este mismo código. */
export interface Body {
  x: number;
  y: number;
  speed: number;
  /** Puntos de paso pendientes: [x, y, x, y, ...]. */
  path: number[];
  /** Índice del siguiente punto de paso dentro de `path`. */
  leg: number;
}

export function createBody(x: number, y: number, speed: number): Body {
  return { x, y, speed, path: [], leg: 0 };
}

export function isMoving(b: Body): boolean {
  return b.leg < b.path.length;
}

export function moveTo(b: Body, nav: NavGrid, x: number, y: number): void {
  b.path = nav.findPath(b.x, b.y, x, y);
  b.leg = 0;
}

export function stop(b: Body): void {
  b.path = [];
  b.leg = 0;
}

/** Avanza el cuerpo `dt` segundos por su ruta, repartiendo el paso entre varios tramos si hace falta. */
export function stepBody(b: Body, dt: number): void {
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
