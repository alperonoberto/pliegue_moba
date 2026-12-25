import { describe, expect, it } from "vitest";
import { createBody, DT, HERO_RADIUS, isMoving, MAP, moveTo, NavGrid, obstacles, stepBody } from "../src/index.ts";
import { rng } from "./util.ts";

const blocks = obstacles(MAP);
const nav = new NavGrid(MAP, blocks);

function wallDistance(x: number, y: number): number {
  let best = Math.min(x, y, MAP.width - x, MAP.height - y);
  for (const w of blocks) {
    const dx = Math.max(w.x - x, x - (w.x + w.w), 0);
    const dy = Math.max(w.y - y, y - (w.y + w.h), 0);
    best = Math.min(best, Math.hypot(dx, dy));
  }
  return best;
}

describe("navegación", () => {
  it("ningún campeón atraviesa muros y todos llegan a su destino", () => {
    const rand = rng(7);
    const b = createBody(300, 1000, 350);
    for (let i = 0; i < 300; i++) {
      const tx = rand() * MAP.width;
      const ty = rand() * MAP.height;
      const goal = nav.nearestWalkable(tx, ty);
      moveTo(b, nav, tx, ty);
      let steps = 0;
      while (isMoving(b) && steps++ < 2000) {
        stepBody(b, DT);
        expect(wallDistance(b.x, b.y)).toBeGreaterThanOrEqual(HERO_RADIUS - 1e-6);
      }
      expect(Math.hypot(b.x - goal.x, b.y - goal.y)).toBeLessThan(1e-6);
    }
  });

  it("un clic dentro de un muro lleva al borde más cercano", () => {
    const w = MAP.walls[1]!;
    const p = nav.nearestWalkable(w.x + w.w / 2, w.y + 10);
    expect(nav.isWalkable(p.x, p.y)).toBe(true);
    expect(p.y).toBeLessThan(w.y);
  });

  it("nearestWalkable coincide con la búsqueda exhaustiva", () => {
    const rand = rng(3);
    for (let i = 0; i < 200; i++) {
      const x = rand() * MAP.width;
      const y = rand() * MAP.height;
      const p = nav.nearestWalkable(x, y);
      let best = nav.isWalkable(x, y) ? 0 : Infinity;
      for (let cy = 0; cy < nav.rows; cy++)
        for (let cx = 0; cx < nav.cols; cx++) {
          if (!nav.isWalkableCell(cx, cy)) continue;
          const px = Math.min(Math.max(x, cx * 40 + 1), cx * 40 + 39);
          const py = Math.min(Math.max(y, cy * 40 + 1), cy * 40 + 39);
          best = Math.min(best, Math.hypot(px - x, py - y));
        }
      expect(Math.hypot(p.x - x, p.y - y)).toBeCloseTo(best, 6);
    }
  });

  it("la línea de visión es la misma en los dos sentidos, también en los bordes de las celdas", () => {
    const rand = rng(11);
    const sight = new NavGrid(MAP, MAP.walls);
    const cell = () => [(1 + Math.floor(rand() * 138)) * 40, (1 + Math.floor(rand() * 48)) * 40] as const;
    // Campo abierto: nada tapa la vista, caiga donde caiga el punto.
    for (let i = 0; i < 500; i++) {
      const [x0, y0] = [800 + Math.floor(rand() * 40) * 20, 760 + Math.floor(rand() * 24) * 20];
      const [x1, y1] = [800 + Math.floor(rand() * 40) * 20, 760 + Math.floor(rand() * 24) * 20];
      expect(sight.lineOfSight(x0, y0, x1, y1)).toBe(true);
    }
    // Lejos de los bordes exactos, ir y volver da lo mismo.
    for (let i = 0; i < 2000; i++) {
      const [ax, ay] = cell();
      const [bx, by] = cell();
      const p = [ax + 3 + rand() * 30, ay + 3 + rand() * 30, bx + 3 + rand() * 30, by + 3 + rand() * 30] as const;
      expect(sight.lineOfSight(p[0], p[1], p[2], p[3])).toBe(sight.lineOfSight(p[2], p[3], p[0], p[1]));
    }
  });

  it("el mapa es simétrico para los dos equipos", () => {
    for (let cy = 0; cy < nav.rows; cy++)
      for (let cx = 0; cx < nav.cols; cx++)
        expect(nav.isWalkableCell(cx, cy)).toBe(nav.isWalkableCell(nav.cols - 1 - cx, nav.rows - 1 - cy));
  });
});
