import { describe, expect, it } from "vitest";
import { packPosition, unpackPosition } from "@pliegue/protocol";
import { CHAMPIONS, DT, DT_MS, GRAPA, Team, World, type Hero, type MoveOrder, type Point } from "@pliegue/sim";
import { Predictor, type Order, type Truth } from "../src/net/predictor.ts";
import { Link, rng } from "./util.ts";

const round = (v: number) => unpackPosition(packPosition(v));
const DASH = CHAMPIONS[GRAPA]!.abilities[2];
const DASH_DISTANCE = DASH.type === "dash" ? DASH.distance : 0;

const truthOf = (w: World, h: Hero): Truth => ({
  ackSeq: h.ackSeq,
  steps: w.tick - h.ackTick,
  x: round(h.x),
  y: round(h.y),
  speed: Math.round(w.speedOf(h)),
  dash: h.dash && { x: round(h.dash.x), y: round(h.dash.y) },
});

const toCommand = (seq: number, o: Order): MoveOrder =>
  o.type === "attack" ? { type: "attack", seq, target: o.target } : o.type === "dash" ? { type: "dash", seq, slot: 2, x: o.x, y: o.y } : { ...o, seq };

/** Juega una partida simulada contra un blanco móvil y mide lo que vería el jugador. */
function play(opts: { oneWay: number; jitter: number; clicksPerSecond: number; seed: number; fight?: boolean }) {
  const rand = rng(opts.seed);
  const w = new World();
  const hero = w.addHero("yo", GRAPA, Team.Indigo);
  const foe = w.addHero("otro", GRAPA, Team.Bermellon);
  Object.assign(hero, { x: 2500, y: 1000, hp: 1e9 });
  Object.assign(foe, { x: 3000, y: 1000, hp: 1e9 });
  w.step();

  // El cliente solo conoce al rival por lo que le llega.
  let known: Point | undefined;
  const me = new Predictor(w.nav, truthOf(w, hero), () => known);
  const up = new Link<MoveOrder>(opts.oneWay, opts.jitter, rand);
  const down = new Link<{ truth: Truth; foe: Point | undefined }>(opts.oneWay, opts.jitter, rand);

  const pos = { x: 0, y: 0 };
  let prev: Point = { x: hero.x, y: hero.y };
  let [worstJump, worstCorrection, clicks, seq, foeSeq] = [0, 0, 0, 0, 0];
  // Relojes desfasados, como en la realidad. 1 ms por iteración.
  let nextServer = 0;
  let nextClient = 13;
  let dashReady = 0;
  const playing = 40_000;
  for (let now = 0; now < playing + 20_000; now++) {
    if (now < playing && rand() < opts.clicksPerSecond / 1000) {
      const x = round(rand() * 5600);
      const y = round(rand() * 2000);
      const dice = rand();
      let order: Order = dice < 0.1 ? { type: "stop" } : { type: "move", x, y };
      if (opts.fight && dice > 0.5 && known) order = { type: "attack", target: foe.id, reach: 170 };
      if (opts.fight && dice > 0.9 && now > dashReady) {
        order = { type: "dash", x, y, distance: DASH_DISTANCE };
        dashReady = now + 12_000;
      }
      clicks++;
      me.order(++seq, order);
      up.send(now, toCommand(seq, order));
    }
    for (const m of up.receive(now)) w.command("yo", m);
    if (now >= nextServer) {
      nextServer += DT_MS;
      if (now < playing && w.tick % 45 === 0) w.command("otro", { type: "move", seq: ++foeSeq, x: rand() * 5600, y: rand() * 2000 });
      w.step();
      down.send(now, { truth: truthOf(w, hero), foe: w.canSee(Team.Indigo, foe) ? { x: round(foe.x), y: round(foe.y) } : undefined });
    }
    for (const m of down.receive(now)) {
      known = m.foe;
      me.reconcile(m.truth);
      worstCorrection = Math.max(worstCorrection, me.lastCorrection);
    }
    if (now >= nextClient) {
      nextClient += DT_MS;
      me.step();
    }
    me.smooth(1);
    me.sample(1 - (nextClient - now) / DT_MS, pos);
    worstJump = Math.max(worstJump, Math.hypot(pos.x - prev.x, pos.y - prev.y));
    prev = { ...pos };
  }
  return { finalError: Math.hypot(pos.x - hero.x, pos.y - hero.y), corrections: me.corrections, clicks, worstCorrection, worstJump };
}

describe("predicción", () => {
  const setup = () => {
    const w = new World();
    const hero = w.addHero("yo", GRAPA, Team.Indigo);
    w.step();
    return { w, hero, me: new Predictor(w.nav, truthOf(w, hero), () => undefined) };
  };

  it("responde en el primer paso, sin esperar al servidor", () => {
    const { hero, me } = setup();
    me.order(1, { type: "move", x: hero.x, y: 1600 });
    me.step();
    const p = { x: 0, y: 0 };
    me.sample(1, p);
    expect(p.y).toBeCloseTo(hero.y + hero.stats.speed * DT, 6);
  });

  it.each<Order>([
    { type: "move", x: 1400, y: 300 },
    { type: "dash", x: 2000, y: 1200, distance: DASH_DISTANCE },
  ])("desde parado y con red estable no corrige nada ($type)", (order) => {
    const { w, hero, me } = setup();
    const LAG = 4; // ticks de ida y de vuelta
    const down: Truth[] = [];
    for (let i = 0; i < 120; i++) {
      if (i === 20) me.order(1, order);
      if (i === 20 + LAG) w.command("yo", toCommand(1, order));
      w.step();
      down.push(truthOf(w, hero));
      if (down.length > LAG) me.reconcile(down.shift()!);
      me.step();
    }
    expect(hero.ackSeq).toBe(1);
    expect(me.corrections).toBe(0);
  });

  it("con red estable corrige como mucho una vez por clic, y poco", () => {
    const r = play({ oneWay: 50, jitter: 0, clicksPerSecond: 1, seed: 1 });
    expect(r.finalError).toBeLessThan(0.5);
    expect(r.corrections).toBeLessThanOrEqual(r.clicks);
    // El desfase entre relojes es de un paso como máximo; al girar en redondo cuenta doble.
    expect(r.worstCorrection).toBeLessThan(350 * DT * 2.1);
  });

  it.each([1, 2, 3])("acaba donde dice el servidor y sin saltos con red irregular (semilla %i)", (seed) => {
    const r = play({ oneWay: 50, jitter: 30, clicksPerSecond: 6, seed });
    expect(r.finalError).toBeLessThan(0.5);
    expect(r.corrections).toBeLessThanOrEqual(r.clicks);
    // A 350 u/s se avanza 0,35 u por ms. Un salto visible sería de decenas.
    expect(r.worstJump).toBeLessThan(3);
  });

  it.each([1, 2, 3])("aguanta persecuciones, saltos y ralentizaciones (semilla %i)", (seed) => {
    const r = play({ oneWay: 50, jitter: 30, clicksPerSecond: 3, seed, fight: true });
    expect(r.finalError).toBeLessThan(0.5);
    // Un salto avanza 1,3 u por ms.
    expect(r.worstJump).toBeLessThan(6);
  });

  it("si el servidor rechaza un salto, vuelve a su sitio", () => {
    const { w, hero, me } = setup();
    hero.ready[2] = 1e9;
    const x = hero.x;
    me.order(1, { type: "dash", x: 2000, y: 1200, distance: DASH_DISTANCE });
    w.command("yo", { type: "dash", seq: 1, slot: 2, x: 2000, y: 1200 });
    const p = { x: 0, y: 0 };
    for (let i = 0; i < 40; i++) {
      w.step();
      me.step();
      me.reconcile(truthOf(w, hero));
      me.smooth(DT_MS);
    }
    me.sample(1, p);
    expect(p.x).toBeCloseTo(x, 0);
  });

  it("se recupera si la pestaña estuvo oculta", () => {
    const { w, hero, me } = setup();
    me.order(1, { type: "move", x: 4000, y: 1000 });
    w.command("yo", { type: "move", seq: 1, x: 4000, y: 1000 });
    for (let i = 0; i < 100; i++) w.step(); // el cliente no avanza
    const p = { x: 0, y: 0 };
    for (let i = 0; i < 60; i++) {
      w.step();
      me.step();
      me.reconcile(truthOf(w, hero));
      me.smooth(DT_MS);
    }
    me.sample(1, p);
    expect(Math.hypot(p.x - hero.x, p.y - hero.y)).toBeLessThan(1);
  });
});
