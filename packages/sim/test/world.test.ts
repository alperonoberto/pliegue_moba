import { describe, expect, it } from "vitest";
import {
  DARDO, DT, GRAPA, isMinion, isStructure, Kind, Team, ticks, World,
  type GameEvent, type Hero, type Slot, type Unit,
} from "../src/index.ts";
import { rng } from "./util.ts";

const { Indigo, Bermellon } = Team;

/** Mundo sin oleadas por medio: los pasos caben antes de la primera. */
function duel(a = GRAPA, b = DARDO, gap = 300) {
  const w = new World();
  const h1 = w.addHero("a", a, Indigo);
  const h2 = w.addHero("b", b, Bermellon);
  Object.assign(h1, { x: 2800 - gap / 2, y: 1000 });
  Object.assign(h2, { x: 2800 + gap / 2, y: 1000 });
  const events: GameEvent[] = [];
  const run = (n: number) => {
    for (let i = 0; i < n; i++) {
      w.step();
      events.push(...w.events);
    }
  };
  run(1);
  return { w, h1, h2, events, run };
}
const structure = (w: World, team: Team, order: number) =>
  [...w.units.values()].find((u) => u.team === team && isStructure(u.kind) && u.order === order)!;

describe("órdenes", () => {
  it("se mueve a la velocidad indicada y confirma la orden", () => {
    const w = new World();
    const u = w.addHero("a", DARDO, Indigo);
    const x = u.x;
    w.command("a", { type: "move", seq: 1, x: x, y: u.y + 600 });
    const y = u.y;
    for (let i = 0; i < 30; i++) w.step();
    expect(u.y - y).toBeCloseTo(u.stats.speed, 6);
    expect([u.ackSeq, u.ackTick]).toEqual([1, 0]);
  });

  it("ignora órdenes repetidas o antiguas", () => {
    const w = new World();
    const u = w.addHero("a", DARDO, Indigo);
    w.command("a", { type: "move", seq: 5, x: 300, y: 1600 });
    w.command("a", { type: "stop", seq: 4 });
    w.step();
    expect(u.ackSeq).toBe(5);
    expect(u.path.length).toBeGreaterThan(0);
  });

  it("un salto seguido de un clic en el mismo tick hace las dos cosas", () => {
    const { w, h1, run } = duel(DARDO, GRAPA, 2000);
    const x = h1.x;
    w.command("a", { type: "dash", seq: 1, slot: 2, x: x - 1000, y: 1000 });
    w.command("a", { type: "move", seq: 2, x: x - 380, y: 1300 });
    run(ticks(3));
    expect(h1.x).toBeCloseTo(x - 380, 0);
    expect(h1.y).toBeCloseTo(1300, 0);
  });
});

describe("combate", () => {
  it("persigue al objetivo y le pega según su armadura", () => {
    const { w, h1, h2, run } = duel(GRAPA, DARDO, 600);
    w.command("a", { type: "attack", seq: 1, target: h2.id });
    run(ticks(2));
    expect(h2.hp).toBeLessThan(h2.maxHp);
    expect(Math.hypot(h1.x - h2.x, h1.y - h2.y)).toBeLessThanOrEqual(130 + 40 + 1);
  });

  it("moverse cancela el golpe a medias", () => {
    const { w, h1, h2, run, events } = duel(GRAPA, DARDO, 100);
    Object.assign(h2, { attackReady: 1e9 });
    w.command("a", { type: "attack", seq: 1, target: h2.id });
    run(3);
    expect(h1.windup).toBeGreaterThan(0);
    w.command("a", { type: "move", seq: 2, x: 2000, y: 1000 });
    run(10);
    expect(events.some((e) => e.type === "swing" && e.source === h1)).toBe(false);
  });

  it("Dardo pega más de lejos y Grapa en cada tercer golpe", () => {
    const hits = (events: GameEvent[], player: string) =>
      events.flatMap((e) => (e.type === "damage" && e.player === player ? [e.amount] : []));
    const far = duel(DARDO, GRAPA, 500);
    far.run(30);
    const near = duel(DARDO, GRAPA, 90);
    near.run(30);
    expect(hits(far.events, "a")[0]).toBeGreaterThan(hits(near.events, "a")[0]!);

    const g = duel(GRAPA, DARDO, 90);
    g.run(ticks(4.5));
    const [h1, h2, h3] = hits(g.events, "a");
    expect(h2).toBe(h1);
    expect(h3! / h1!).toBeCloseTo(1.8, 1);
  });

  it("cada habilidad hace lo que dice", () => {
    const cast = (w: World, slot: Slot, x: number, y: number) => w.command("a", { type: "cast", slot, x, y });

    const q = duel(GRAPA, DARDO, 250);
    cast(q.w, 0, q.h2.x, q.h2.y);
    q.run(12);
    expect(q.w.speedOf(q.h2)).toBeCloseTo(q.h2.stats.speed * 0.65);
    expect(q.h2.hp).toBeLessThan(q.h2.maxHp);

    const r = duel(GRAPA, DARDO, 500);
    cast(r.w, 3, r.h2.x, r.h2.y);
    r.run(ticks(0.8));
    r.w.command("b", { type: "move", seq: 1, x: 3500, y: 1000 });
    const x = r.h2.x;
    r.run(10);
    expect(r.h2.x).toBe(x);

    const s = duel(GRAPA, DARDO, 400);
    cast(s.w, 1, 0, 0);
    s.run(20);
    expect(s.h1.hp).toBe(s.h1.maxHp);
    expect(s.h1.shield).toBeLessThan(180);

    const e = duel(GRAPA, DARDO, 500);
    e.w.command("a", { type: "dash", seq: 1, slot: 2, x: 3500, y: 1000 });
    e.run(20);
    expect(e.h2.hp).toBeLessThan(e.h2.maxHp);
    expect(e.h1.x).toBeLessThan(e.h2.x);

    const d = duel(DARDO, GRAPA, 1800);
    cast(d.w, 3, d.h2.x, d.h2.y);
    d.run(ticks(2));
    expect(d.h2.hp).toBeLessThan(d.h2.maxHp - 200);
  });

  it("respeta la recarga", () => {
    const { w, h1, events, run } = duel(DARDO, GRAPA, 1500);
    for (let i = 0; i < 100; i++) {
      w.command("a", { type: "cast", slot: 0, x: 2800, y: 1000 });
      run(1);
    }
    expect(events.filter((e) => e.type === "bolt" && e.source === h1)).toHaveLength(1);
  });

  it("muere, suma la baja y reaparece en su base", () => {
    const { w, h1, h2, events, run } = duel(GRAPA, DARDO, 100);
    h2.hp = 10;
    run(20);
    expect(h2.alive).toBe(false);
    expect(w.units.has(h2.id)).toBe(false);
    expect([h1.kills, h2.deaths]).toEqual([1, 1]);
    expect(events.some((e) => e.type === "kill" && e.killer === h1)).toBe(true);
    run(ticks(7));
    expect(h2.alive).toBe(true);
    expect(h2.hp).toBe(h2.maxHp);
    expect(h2.x).toBeGreaterThan(5000);
  });

  it("antes de empezar la partida no hay daño ni oleadas", () => {
    const w = new World({ live: false });
    const a = w.addHero("a", GRAPA, Indigo);
    const b = w.addHero("b", DARDO, Bermellon);
    Object.assign(a, { x: 2800, y: 1000 });
    Object.assign(b, { x: 2900, y: 1000 });
    for (let i = 0; i < ticks(10); i++) w.step();
    expect([a.hp, b.hp]).toEqual([a.maxHp, b.maxHp]);
    expect([...w.units.values()].some((u) => isMinion(u.kind))).toBe(false);
  });
});

describe("estructuras", () => {
  it("solo se puede dañar la primera que siga en pie", () => {
    const w = new World();
    const core = structure(w, Bermellon, 2);
    const tower = structure(w, Bermellon, 1);
    expect([w.isProtected(core), w.isProtected(tower), w.isProtected(structure(w, Bermellon, 0))]).toEqual([true, true, false]);
    structure(w, Bermellon, 0).hp = 0;
    w.step();
    expect([w.isProtected(core), w.isProtected(tower)]).toEqual([true, false]);
  });

  it("el tintero prefiere súbditos, salvo que ataques a un campeón bajo su alcance", () => {
    const w = new World();
    const tower = structure(w, Bermellon, 0);
    const hero = w.addHero("a", DARDO, Indigo);
    const ally = w.addHero("b", GRAPA, Bermellon);
    Object.assign(hero, { x: tower.x - 500, y: tower.y, attackReady: 1e9 });
    Object.assign(ally, { x: tower.x, y: tower.y + 150, attackReady: 1e9 });
    const minion = w.spawnMinion(Kind.Siege, Indigo, tower.x - 550, tower.y + 60);
    w.step();
    w.step();
    expect(tower.target).toBe(minion);
    w.command("a", { type: "cast", slot: 0, x: ally.x, y: ally.y });
    for (let i = 0; i < 20 && tower.target !== hero; i++) w.step();
    expect(tower.target).toBe(hero);
  });
});

describe("niebla", () => {
  it("no se ve ni se puede atacar lo que está lejos o tras un muro", () => {
    const { w, h1, h2, run } = duel(DARDO, GRAPA, 1600);
    expect(w.canSee(Indigo, h2)).toBe(false);
    w.command("a", { type: "attack", seq: 1, target: h2.id });
    run(1);
    expect(h1.ordered).toBe(null);

    // Uno a cada lado de un muro, muy cerca.
    const wall = w.map.walls[1]!;
    Object.assign(h1, { x: wall.x + wall.w / 2, y: wall.y - 60 });
    Object.assign(h2, { x: wall.x + wall.w / 2, y: wall.y + wall.h + 60 });
    run(1);
    expect(w.canSee(Bermellon, h1)).toBe(false);
    Object.assign(h1, { x: wall.x - 100, y: wall.y + wall.h + 60 });
    run(1);
    expect(w.canSee(Bermellon, h1)).toBe(true);
  });
});

/** Jugador muy simple: ataca lo que ve y usa habilidades al azar. */
function brain(w: World, me: Hero, rand: () => number, seq: number) {
  let best: Unit | null = null;
  for (const u of w.units.values()) {
    if (u.team === me.team || !w.canSee(me.team, u) || w.isProtected(u)) continue;
    if (!best || Math.hypot(u.x - me.x, u.y - me.y) < Math.hypot(best.x - me.x, best.y - me.y)) best = u;
  }
  if (me.hp < me.maxHp * 0.3) w.command(me.player, { type: "move", seq, ...w.map.spawns[me.team][0]! });
  else if (best) {
    w.command(me.player, { type: "attack", seq, target: best.id });
    const slot = Math.floor(rand() * 4) as Slot;
    if (me.champion.abilities[slot].type !== "dash") w.command(me.player, { type: "cast", slot, x: best.x, y: best.y });
  }
}

describe("partida completa", () => {
  it("sin jugadores, los dos equipos quedan igualados", () => {
    const w = new World();
    for (let i = 0; i < ticks(180); i++) w.step();
    expect(w.winner).toBe(null);
    const hp = (team: Team) => [...w.units.values()].filter((u) => u.team === team && isStructure(u.kind)).length;
    expect(hp(Indigo)).toBe(hp(Bermellon));
    expect(w.units.size).toBeLessThan(80);
  });

  it.each([1, 2])("un equipo con ventaja gana en un tiempo razonable (semilla %i)", (seed) => {
    const w = new World();
    const rand = rng(seed);
    w.addHero("a", DARDO, Indigo);
    w.addHero("b", GRAPA, Indigo);
    w.addHero("c", GRAPA, Bermellon);
    let seq = 0;
    while (w.winner === null && w.tick < ticks(60 * 40)) {
      if (w.tick % 15 === 0) for (const h of w.heroes.values()) if (h.alive) brain(w, h, rand, ++seq);
      w.step();
      for (const u of w.units.values()) if (!Number.isFinite(u.x + u.y + u.hp)) throw new Error("Estado no válido");
    }
    const minutes = (w.tick * DT) / 60;
    expect(w.winner).toBe(Indigo);
    expect(minutes).toBeGreaterThan(4);
    expect(minutes).toBeLessThan(30);
  });

  it("es determinista", () => {
    const run = () => {
      const w = new World();
      const rand = rng(5);
      w.addHero("a", DARDO, Indigo);
      w.addHero("b", GRAPA, Bermellon);
      for (let i = 0, seq = 0; i < ticks(90); i++) {
        if (i % 15 === 0) for (const h of w.heroes.values()) if (h.alive) brain(w, h, rand, ++seq);
        w.step();
      }
      return JSON.stringify([...w.units.values()].map((u) => [u.id, u.x, u.y, u.hp]));
    };
    expect(run()).toBe(run());
  });
});
