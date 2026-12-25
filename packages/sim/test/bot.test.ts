import { describe, expect, it } from "vitest";
import { Bot, DARDO, Difficulty, GRAPA, Team, ticks, World } from "../src/index.ts";
import { rng } from "./util.ts";

function game(seed: number, levels: [Difficulty, Difficulty]) {
  const rand = rng(seed);
  const world = new World();
  const bots = [DARDO, GRAPA, DARDO, GRAPA].map((champion, i) => {
    const team = (i >> 1) as Team;
    world.addHero(`b${i}`, champion, team);
    return new Bot(`b${i}`, levels[team], rand);
  });
  return {
    world,
    run(seconds: number) {
      for (let i = 0; i < ticks(seconds) && world.winner === null; i++) {
        for (const b of bots) b.think(world);
        world.step();
      }
    },
  };
}

describe("bots", () => {
  it("terminan partidas y el nivel normal gana al fácil", () => {
    let wins = 0;
    for (let seed = 1; seed <= 4; seed++) {
      const strong = (seed % 2) as Team;
      const g = game(seed, strong === Team.Indigo ? [1, 0] : [0, 1]);
      g.run(40 * 60);
      expect(g.world.winner).not.toBeNull();
      if (g.world.winner === strong) wins++;
    }
    expect(wins).toBeGreaterThanOrEqual(3);
  }, 30_000);

  it("la misma semilla da la misma partida", () => {
    const summary = () => {
      const g = game(9, [1, 1]);
      g.run(180);
      return [...g.world.heroes.values()].map((h) => [h.x, h.y, h.hp, h.kills]);
    };
    expect(summary()).toEqual(summary());
  });

  it("no reacciona a enemigos que su equipo no ve", () => {
    const positions = (hidden: boolean) => {
      const world = new World({ live: false });
      const me = world.addHero("yo", DARDO, Team.Indigo);
      const foe = world.addHero("otro", GRAPA, Team.Bermellon);
      const bot = new Bot("yo", Difficulty.Normal, rng(3));
      world.step();
      // Fuera de la visión, pero en dos sitios distintos.
      Object.assign(foe, hidden ? { x: 5000, y: 300 } : { x: 4200, y: 1700 });
      for (let i = 0; i < ticks(3); i++) {
        bot.think(world);
        world.step();
        expect(world.canSee(Team.Indigo, foe)).toBe(false);
      }
      return [me.x, me.y];
    };
    expect(positions(true)).toEqual(positions(false));
  });
});
