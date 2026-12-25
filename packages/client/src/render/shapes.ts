import { HERO_RADIUS, Kind, Team, type GameMap } from "@pliegue/sim";
import { Graphics, type Renderer, type Texture } from "pixi.js";
import { DESK, GRID, INK, LANE, PAPER, PENCIL, RUBBLE, TEAM_COLORS, WALL_FOLD, WALL_SIDE, WALL_TOP } from "./palette.ts";

type Tones = { light: number; mid: number; dark: number };
type ByTeam = Record<Team, Texture>;

export interface Textures {
  /** Por identificador de campeón. */
  heroes: ByTeam[];
  /** Marca bajo los campeones: círculo para Índigo y rombo para Bermellón, para no depender del color. */
  base: ByTeam;
  units: Record<Exclude<Kind, typeof Kind.Hero>, ByTeam>;
  drop: Texture;
  plane: Texture;
  disc: Texture;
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
  const both = (draw: (c: Tones) => Graphics): ByTeam => ({
    [Team.Indigo]: bake(draw(TEAM_COLORS[Team.Indigo])),
    [Team.Bermellon]: bake(draw(TEAM_COLORS[Team.Bermellon])),
  });
  const r = HERO_RADIUS;
  const white = { light: 0xffffff, mid: 0xf1f1f1, dark: 0xd8d8d8 };
  return {
    heroes: [both((c) => plane(r, c)), both((c) => stapler(r, c))],
    base: {
      [Team.Indigo]: bake(new Graphics().circle(0, 0, r * 1.3).fill({ color: TEAM_COLORS[Team.Indigo].mid, alpha: 0.22 }).stroke({ width: 4, color: TEAM_COLORS[Team.Indigo].dark })),
      [Team.Bermellon]: bake(new Graphics().poly([0, -r * 1.6, r * 1.6, 0, 0, r * 1.6, -r * 1.6, 0]).fill({ color: TEAM_COLORS[Team.Bermellon].mid, alpha: 0.22 }).stroke({ width: 4, color: TEAM_COLORS[Team.Bermellon].dark })),
    },
    units: {
      [Kind.Melee]: both(bird),
      [Kind.Ranged]: both(blowpipe),
      [Kind.Siege]: both(cannon),
      [Kind.Tower]: both(inkwell),
      [Kind.Core]: both(seal),
    },
    drop: bake(new Graphics().circle(0, 0, 10).fill(0xffffff)),
    plane: bake(plane(r, white)),
    disc: bake(new Graphics().circle(0, 0, 100).fill(0xffffff)),
    ring: bake(new Graphics().circle(0, 0, 100).stroke({ width: 5, color: 0xffffff })),
  };
}

function plane(r: number, c: Tones): Graphics {
  return new Graphics()
    .poly([r * 1.25, 0, -r, -r, -r * 0.55, 0]).fill(c.light)
    .poly([r * 1.25, 0, -r, r, -r * 0.55, 0]).fill(c.mid)
    .poly([r * 1.25, 0, -r * 0.55, -r * 0.22, -r * 0.55, r * 0.22]).fill(c.dark);
}

function stapler(r: number, c: Tones): Graphics {
  return new Graphics()
    .roundRect(-r * 1.15, -r * 0.62, r * 2.3, r * 1.24, r * 0.3).fill(c.dark)
    .roundRect(-r * 1.05, -r * 0.45, r * 2.1, r * 0.9, r * 0.25).fill(c.mid)
    .poly([-r * 1.05, -r * 0.4, r * 0.9, -r * 0.4, r * 0.6, 0, -r * 1.05, 0]).fill(c.light)
    .rect(r * 0.85, -r * 0.5, r * 0.25, r).fill(0xd9d9d9)
    .circle(-r * 0.8, 0, r * 0.16).fill(0xd9d9d9);
}

function bird(c: Tones): Graphics {
  return new Graphics()
    .poly([26, 0, 0, -14, -6, 0]).fill(c.light)
    .poly([26, 0, 0, 14, -6, 0]).fill(c.mid)
    .poly([-6, 0, -24, -20, -16, 0]).fill(c.mid)
    .poly([-6, 0, -24, 20, -16, 0]).fill(c.dark);
}

function blowpipe(c: Tones): Graphics {
  return new Graphics()
    .poly([4, -18, 4, 18, -20, 0]).fill(c.mid)
    .poly([4, -18, 4, 0, -20, 0]).fill(c.light)
    .rect(0, -5, 30, 10).fill(c.dark);
}

function cannon(c: Tones): Graphics {
  return new Graphics()
    .rect(-28, -26, 44, 52).fill(c.dark)
    .poly([-28, -26, 16, -26, -6, 0]).fill(c.light)
    .poly([-28, 26, 16, 26, -6, 0]).fill(c.mid)
    .rect(-8, -11, 46, 22).fill(c.dark)
    .rect(-8, -11, 46, 9).fill(c.mid);
}

function inkwell(c: Tones): Graphics {
  return new Graphics()
    .poly([-55, -55, 55, -55, 55, 55, -55, 55]).fill(0xfffaf0).stroke({ width: 4, color: c.dark })
    .poly([-55, -55, 55, -55, 0, 0]).fill(0xefe6d2)
    .circle(0, 0, 42).fill(c.dark)
    .circle(0, 0, 32).fill(c.mid)
    .circle(-9, -10, 9).fill(c.light);
}

function seal(c: Tones): Graphics {
  const g = new Graphics();
  const pts: number[] = [];
  for (let i = 0; i < 32; i++) {
    const a = (i / 32) * Math.PI * 2;
    const rad = i % 2 ? 118 : 134;
    pts.push(Math.cos(a) * rad, Math.sin(a) * rad);
  }
  return g
    .poly(pts).fill(c.dark)
    .circle(0, 0, 98).fill(c.mid)
    .circle(0, 0, 98).stroke({ width: 6, color: c.light })
    // Una pajarita en relieve.
    .poly([50, 0, -10, -42, -24, 0]).fill(c.light)
    .poly([50, 0, -10, 42, -24, 0]).fill(c.dark)
    .poly([-24, 0, -58, -40, -44, 0]).fill(c.light)
    .poly([-24, 0, -58, 40, -44, 0]).fill(c.dark);
}

/** Papel cuadriculado, calle y muros. No cambia nunca, así que se sube a la GPU una sola vez. */
export function createGround(map: GameMap): Graphics {
  const g = new Graphics();
  g.rect(-2000, -2000, map.width + 4000, map.height + 4000).fill(DESK);
  g.rect(14, 18, map.width, map.height).fill({ color: 0x000000, alpha: 0.18 });
  g.rect(0, 0, map.width, map.height).fill(PAPER);
  g.rect(400, map.height / 2 - 230, map.width - 800, 460).fill(LANE);
  for (let x = 160; x < map.width; x += 160) g.rect(x - 1, 0, 2, map.height).fill(GRID);
  for (let y = 160; y < map.height; y += 160) g.rect(0, y - 1, map.width, 2).fill(GRID);

  for (const team of [Team.Indigo, Team.Bermellon]) {
    const s = map.spawns[team][0]!;
    g.circle(s.x, s.y, 260)
      .fill({ color: TEAM_COLORS[team].light, alpha: 0.25 })
      .stroke({ width: 5, color: TEAM_COLORS[team].mid, alpha: 0.6 });
  }
  // Escombros bajo cada estructura: quedan a la vista cuando cae, y siguen cortando el paso.
  for (const { x, y, size: s } of map.structures) {
    g.rect(x - s / 2, y - s / 2, s, s).fill(RUBBLE).stroke({ width: 3, color: PENCIL });
    g.poly([x - s / 2, y - s / 2, x + s * 0.2, y - s * 0.1, x - s * 0.1, y + s / 2]).fill({ color: INK, alpha: 0.15 });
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
