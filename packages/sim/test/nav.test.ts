import { describe, expect, it } from "vitest";
import { createBody, DT, HERO_RADIUS, isMoving, moveTo, NavGrid, stepBody, TEST_MAP, Team, World } from "../src/index.ts";

const nav = new NavGrid(TEST_MAP);

/** Generador con semilla: los fallos se pueden reproducir. */
function rng(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

function wallDistance(x: number, y: number): number {
  let best = Math.min(x, y, TEST_MAP.width - x, TEST_MAP.height - y);
  for (const w of TEST_MAP.walls) {
    const dx = Math.max(w.x - x, x - (w.x + w.w), 0);
    const dy = Math.max(w.y - y, y - (w.y + w.h), 0);
    best = Math.min(best, Math.hypot(dx, dy));
  }
  return best;
}

describe("navegación", () => {
  it("ningún campeón atraviesa muros y todos llegan a su destino", () => {
    const rand = rng(7);
    const b = createBody(360, 2700, 350);
    for (let i = 0; i < 300; i++) {
      const tx = rand() * TEST_MAP.width;
      const ty = rand() * TEST_MAP.height;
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
    const w = TEST_MAP.walls[0]!;
    const p = nav.nearestWalkable(w.x + w.w / 2, w.y + 10);
    expect(nav.isWalkable(p.x, p.y)).toBe(true);
    expect(p.y).toBeLessThan(w.y);
  });

  it("nearestWalkable coincide con la búsqueda exhaustiva", () => {
    const rand = rng(3);
    for (let i = 0; i < 200; i++) {
      const x = rand() * TEST_MAP.width;
      const y = rand() * TEST_MAP.height;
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

  it("el mapa es simétrico para los dos equipos", () => {
    for (let cy = 0; cy < nav.rows; cy++)
      for (let cx = 0; cx < nav.cols; cx++)
        expect(nav.isWalkableCell(cx, cy)).toBe(nav.isWalkableCell(nav.cols - 1 - cx, nav.rows - 1 - cy));
  });
});

describe("mundo", () => {
  it("se mueve a la velocidad indicada y confirma la orden", () => {
    const w = new World(TEST_MAP);
    const u = w.addUnit("a", Team.Indigo);
    const x = u.x;
    w.command("a", { type: "move", seq: 1, x: x + 1000, y: u.y });
    for (let i = 0; i < 30; i++) w.step();
    expect(u.x - x).toBeCloseTo(u.speed, 6);
    expect(u.ackSeq).toBe(1);
    expect(u.ackTick).toBe(0);
  });

  it("ignora órdenes repetidas o antiguas", () => {
    const w = new World(TEST_MAP);
    const u = w.addUnit("a", Team.Indigo);
    w.command("a", { type: "move", seq: 5, x: 1000, y: 2800 });
    w.command("a", { type: "stop", seq: 4 });
    w.step();
    expect(u.ackSeq).toBe(5);
    w.command("a", { type: "stop", seq: 5 });
    w.step();
    expect(isMoving(u)).toBe(true);
  });
});
