import { HERO_RADIUS, Team, type GameMap } from "@pliegue/sim";
import { Graphics, type Renderer, type Texture } from "pixi.js";
import { DESK, GRID, PAPER, PENCIL, TEAM_COLORS, WALL_FOLD, WALL_SIDE, WALL_TOP } from "./palette.ts";

export interface Textures {
  hero: Record<Team, Texture>;
  ring: Texture;
}

/** Las figuras se dibujan una sola vez al arrancar y después son sprites que se pintan juntos. */
export function createTextures(renderer: Renderer): Textures {
  const bake = (g: Graphics) => {
    // El origen del dibujo es el centro de colisión, aunque la figura no sea simétrica.
    const b = g.getLocalBounds();
    const defaultAnchor = { x: -b.x / b.width, y: -b.y / b.height };
    const texture = renderer.generateTexture({ target: g, resolution: 2, antialias: true, defaultAnchor });
    g.destroy();
    return texture;
  };
  const r = HERO_RADIUS;
  return {
    hero: {
      // Índigo es un dardo de una punta y Bermellón tiene dos alas: se distinguen sin ver el color.
      [Team.Indigo]: bake(dart(r, TEAM_COLORS[Team.Indigo])),
      [Team.Bermellon]: bake(kite(r, TEAM_COLORS[Team.Bermellon])),
    },
    ring: bake(new Graphics().circle(0, 0, 40).stroke({ width: 6, color: 0xffffff })),
  };
}

type Tones = { light: number; mid: number; dark: number };

function dart(r: number, c: Tones): Graphics {
  return new Graphics()
    .poly([r * 1.25, 0, -r, -r, -r * 0.55, 0]).fill(c.light)
    .poly([r * 1.25, 0, -r, r, -r * 0.55, 0]).fill(c.mid)
    .poly([r * 1.25, 0, -r * 0.55, -r * 0.22, -r * 0.55, r * 0.22]).fill(c.dark);
}

function kite(r: number, c: Tones): Graphics {
  return new Graphics()
    .poly([r * 1.1, 0, 0, -r * 1.1, -r * 0.2, 0]).fill(c.light)
    .poly([r * 1.1, 0, 0, r * 1.1, -r * 0.2, 0]).fill(c.mid)
    .poly([-r * 0.2, 0, 0, -r * 1.1, -r, -r * 0.55]).fill(c.mid)
    .poly([-r * 0.2, 0, 0, r * 1.1, -r, r * 0.55]).fill(c.dark);
}

/** Papel cuadriculado y muros plegados. No cambia nunca, así que se sube a la GPU una sola vez. */
export function createGround(map: GameMap): Graphics {
  const g = new Graphics();
  g.rect(-2000, -2000, map.width + 4000, map.height + 4000).fill(DESK);
  g.rect(14, 18, map.width, map.height).fill({ color: 0x000000, alpha: 0.18 });
  g.rect(0, 0, map.width, map.height).fill(PAPER);
  for (let x = 160; x < map.width; x += 160) g.rect(x - 1, 0, 2, map.height).fill(GRID);
  for (let y = 160; y < map.height; y += 160) g.rect(0, y - 1, map.width, 2).fill(GRID);

  for (const team of [Team.Indigo, Team.Bermellon]) {
    const s = map.spawns[team][0]!;
    g.circle(s.x, s.y + (team === Team.Indigo ? 100 : -100), 260)
      .fill({ color: TEAM_COLORS[team].light, alpha: 0.25 })
      .stroke({ width: 5, color: TEAM_COLORS[team].mid, alpha: 0.6 });
  }

  for (const { x, y, w, h } of map.walls) {
    const fold = Math.min(w, h) * 0.5;
    g.rect(x + 12, y + 16, w, h).fill({ color: 0x000000, alpha: 0.14 });
    g.rect(x, y, w, h).fill(WALL_SIDE);
    g.rect(x, y, w, h - 14).fill(WALL_TOP);
    g.poly([x + w - fold, y, x + w, y, x + w, y + fold]).fill(WALL_FOLD);
    g.rect(x, y, w, h).stroke({ width: 2, color: PENCIL });
  }
  return g;
}
