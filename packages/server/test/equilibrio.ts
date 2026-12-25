/**
 * Enfrenta a los bots entre sí para medir el equilibrio y la duración. Uso: pnpm equilibrio [partidas]
 * Cada emparejamiento se juega en los dos lados del mapa.
 */
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { Bot, CHAMPIONS, Difficulty, DT, Team, ticks, World } from "@pliegue/sim";
import { rng } from "../../sim/test/util.ts";

const games = Number(process.argv[2] ?? 10);
const LIMIT = ticks(45 * 60);

type Levels = readonly [Difficulty, Difficulty];

interface Result {
  winner: Team | null;
  minutes: number;
  kills: [number, number];
  used: number[];
}

function play(indigo: number[], bermellon: number[], seed: number, levels: Levels = [Difficulty.Normal, Difficulty.Normal]): Result {
  const rand = rng(seed);
  for (let i = 0; i < 10; i++) rand();
  const w = new World();
  const bots: Bot[] = [];
  const enter = (list: number[], team: Team) =>
    list.forEach((c, i) => {
      w.addHero(`${team}${i}`, c, team);
      bots.push(new Bot(`${team}${i}`, levels[team], rand));
    });
  enter(indigo, Team.Indigo);
  enter(bermellon, Team.Bermellon);
  const used = [0, 0, 0, 0, 0, 0, 0, 0];
  while (w.winner === null && w.tick < LIMIT) {
    for (const b of bots) b.think(w);
    w.step();
    for (const e of w.events) if (e.type === "cast" || e.type === "bolt") used[e.championId * 4 + e.slot]!++;
  }
  const kills = (t: Team) => [...w.heroes.values()].reduce((n, h) => n + (h.team === t ? h.kills : 0), 0);
  return { winner: w.winner, minutes: (w.tick * DT) / 60, kills: [kills(Team.Indigo), kills(Team.Bermellon)], used };
}

function compare(label: string, a: number[], b: number[], levels?: Levels) {
  let [wins, draws, ka, kb] = [0, 0, 0, 0];
  const times: number[] = [];
  const used = [0, 0, 0, 0, 0, 0, 0, 0];
  for (let i = 0; i < games; i++) {
    const swap = i % 2 === 1;
    const flipped: Levels | undefined = levels && [levels[1], levels[0]];
    const r = swap ? play(b, a, i + 1, flipped) : play(a, b, i + 1, levels);
    const side = swap ? Team.Bermellon : Team.Indigo;
    if (r.winner === null) draws++;
    else if (r.winner === side) wins++;
    ka += r.kills[side];
    kb += r.kills[swap ? 0 : 1];
    times.push(r.minutes);
    r.used.forEach((n, k) => (used[k]! += n));
  }
  times.sort((x, y) => x - y);
  console.log(
    `${label}: gana el primero ${wins}/${games}${draws ? ` (${draws} sin acabar)` : ""} · bajas ${(ka / games).toFixed(1)}-${(kb / games).toFixed(1)} · ` +
      `${times[0]!.toFixed(0)}-${times.at(-1)!.toFixed(0)} min, mediana ${times[times.length >> 1]!.toFixed(1)} · ` +
      CHAMPIONS.map((c, k) => `${c.name} QWER ${used.slice(k * 4, k * 4 + 4).map((n) => (n / games).toFixed(0)).join("/")}`).join(" · "),
  );
}

const comparisons = [
  () => compare("1v1 Dardo contra Grapa", [0], [1]),
  () => compare("2v2 Dardo+Dardo contra Grapa+Grapa", [0, 0], [1, 1]),
  () => compare("3v3 DGD contra GDG", [0, 1, 0], [1, 0, 1]),
  () => compare("2v2 iguales, normal contra fácil", [0, 1], [0, 1], [Difficulty.Normal, Difficulty.Easy]),
];

// Cada comparación va en su propio proceso, para repartirlas entre los núcleos.
if (process.argv[3]) comparisons[Number(process.argv[3])]!();
else
  await Promise.all(
    comparisons.map(async (_, i) => {
      const args = [...process.execArgv, fileURLToPath(import.meta.url), String(games), String(i)];
      process.stdout.write((await promisify(execFile)(process.execPath, args)).stdout);
    }),
  );
