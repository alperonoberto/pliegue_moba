import { describe, expect, it } from "vitest";
import { packPosition, unpackPosition } from "@pliegue/protocol";
import { DT, DT_MS, HERO_SPEED, Team, TEST_MAP, World } from "@pliegue/sim";
import { RenderClock, Track } from "../src/net/interpolation.ts";
import { Predictor } from "../src/net/predictor.ts";

function rng(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

/** Canal en orden (como TCP) con latencia y variación, en tiempo simulado. */
class Link<T> {
  private queue: { due: number; msg: T }[] = [];
  private last = 0;
  constructor(private latency: number, private jitter: number, private rand: () => number) {}
  send(now: number, msg: T) {
    this.last = Math.max(this.last, now + this.latency + this.rand() * this.jitter);
    this.queue.push({ due: this.last, msg });
  }
  receive(now: number): T[] {
    const n = this.queue.findIndex((m) => m.due > now);
    return this.queue.splice(0, n < 0 ? this.queue.length : n).map((m) => m.msg);
  }
}

type Up = { seq: number; target: { x: number; y: number } | null };
type Down = { ackSeq: number; steps: number; x: number; y: number };

/** Juega una partida simulada y mide lo que vería el jugador. */
function play(opts: { oneWay: number; jitter: number; seconds: number; clicksPerSecond: number; seed: number }) {
  const rand = rng(opts.seed);
  const world = new World(TEST_MAP);
  const unit = world.addUnit("yo", Team.Indigo);
  const me = new Predictor(world.nav, unit.x, unit.y, unit.speed);
  const up = new Link<Up>(opts.oneWay, opts.jitter, rand);
  const down = new Link<Down>(opts.oneWay, opts.jitter, rand);

  const pos = { x: 0, y: 0 };
  let prev = { x: unit.x, y: unit.y };
  let worstJump = 0;
  let worstCorrection = 0;
  let clicks = 0;
  // Relojes desfasados, como en la realidad. 1 ms por iteración.
  let nextServer = 0;
  let nextClient = 13;
  const clickUntil = opts.seconds * 1000;
  for (let now = 0; now < clickUntil + 20_000; now++) {
    if (now < clickUntil && rand() < opts.clicksPerSecond / 1000) {
      const target = rand() < 0.1 ? null : { x: unpackPosition(packPosition(rand() * 4800)), y: unpackPosition(packPosition(rand() * 3200)) };
      clicks++;
      up.send(now, { seq: me.order(target), target });
    }
    for (const m of up.receive(now))
      world.command("yo", m.target ? { type: "move", seq: m.seq, ...m.target } : { type: "stop", seq: m.seq });
    if (now >= nextServer) {
      nextServer += DT_MS;
      world.step();
      down.send(now, {
        ackSeq: unit.ackSeq,
        steps: world.tick - unit.ackTick,
        x: unpackPosition(packPosition(unit.x)),
        y: unpackPosition(packPosition(unit.y)),
      });
    }
    for (const m of down.receive(now)) {
      me.reconcile(m.ackSeq, m.steps, m.x, m.y);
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
  return { finalError: Math.hypot(pos.x - unit.x, pos.y - unit.y), corrections: me.corrections, clicks, worstCorrection, worstJump };
}

describe("predicción", () => {
  it("responde en el primer paso, sin esperar al servidor", () => {
    const world = new World(TEST_MAP);
    const me = new Predictor(world.nav, 360, 2700, HERO_SPEED);
    me.order({ x: 1000, y: 2700 });
    me.step();
    const p = { x: 0, y: 0 };
    me.sample(1, p);
    expect(p.x).toBeCloseTo(360 + HERO_SPEED * DT, 6);
  });

  it("desde parado y con red estable no corrige nada", () => {
    const world = new World(TEST_MAP);
    const unit = world.addUnit("yo", Team.Indigo);
    const me = new Predictor(world.nav, unit.x, unit.y, unit.speed);
    const target = { x: 1400, y: 2300 };
    const LAG = 4; // ticks de ida y de vuelta
    const down: (() => void)[] = [];
    for (let i = 0; i < 120; i++) {
      if (i === 20) me.order(target);
      if (i === 20 + LAG) world.command("yo", { type: "move", seq: 1, ...target });
      world.step();
      const { ackSeq, ackTick, x, y } = unit;
      const steps = world.tick - ackTick;
      down.push(() => me.reconcile(ackSeq, steps, x, y));
      if (down.length > LAG) down.shift()!();
      me.step();
    }
    expect(unit.ackSeq).toBe(1);
    expect(me.corrections).toBe(0);
  });

  it("con red estable corrige como mucho una vez por clic, y poco", () => {
    const r = play({ oneWay: 50, jitter: 0, seconds: 60, clicksPerSecond: 1, seed: 1 });
    expect(r.finalError).toBeLessThan(0.5);
    expect(r.corrections).toBeLessThanOrEqual(r.clicks);
    // El desfase entre relojes es de un paso como máximo; al girar en redondo cuenta doble.
    expect(r.worstCorrection).toBeLessThan(HERO_SPEED * DT * 2.1);
  });

  it.each([1, 2, 3, 4, 5])("acaba donde dice el servidor y sin saltos con 100 ms de latencia y red irregular (semilla %i)", (seed) => {
    const r = play({ oneWay: 50, jitter: 30, seconds: 60, clicksPerSecond: 6, seed });
    expect(r.finalError).toBeLessThan(0.5);
    // A 350 u/s se avanza 0,35 u por ms. Un salto visible sería de decenas.
    expect(r.worstJump).toBeLessThan(3);
    expect(r.corrections).toBeLessThanOrEqual(r.clicks);
  });

  it("se recupera si la pestaña estuvo oculta", () => {
    const world = new World(TEST_MAP);
    const unit = world.addUnit("yo", Team.Indigo);
    const me = new Predictor(world.nav, unit.x, unit.y, unit.speed);
    world.command("yo", { type: "move", seq: me.order({ x: 4000, y: 400 }), x: 4000, y: 400 });
    for (let i = 0; i < 200; i++) world.step(); // el cliente no avanza
    const p = { x: 0, y: 0 };
    for (let i = 0; i < 60; i++) {
      world.step();
      me.step();
      me.reconcile(unit.ackSeq, world.tick - unit.ackTick, unit.x, unit.y);
      me.smooth(DT_MS);
    }
    me.sample(1, p);
    expect(Math.hypot(p.x - unit.x, p.y - unit.y)).toBeLessThan(1);
  });
});

describe("interpolación", () => {
  it("mueve a los demás con fluidez aunque los paquetes lleguen irregulares", () => {
    const rand = rng(9);
    const link = new Link<number>(50, 30, rand);
    const clock = new RenderClock();
    const track = new Track();
    const p = { x: 0, y: 0 };
    const speed = HERO_SPEED * DT; // unidades por tick
    let lastX = 0;
    const steps: number[] = [];
    let nextTick = 0;
    let tick = 0;
    for (let now = 0; now < 20_000; now++) {
      if (now >= nextTick) {
        nextTick += DT_MS;
        link.send(now, ++tick);
      }
      for (const t of link.receive(now)) {
        track.push(t, t * speed, 0);
        clock.onSnapshot(t, now);
      }
      if (now % 16 === 0) {
        track.sample(clock.advance(now, 16), p);
        if (now > 5000) steps.push(p.x - lastX);
        lastX = p.x;
      }
    }
    const ideal = (HERO_SPEED * 16) / 1000;
    const bad = steps.filter((s) => Math.abs(s - ideal) > ideal * 0.25).length;
    expect(bad / steps.length).toBeLessThan(0.01);
    expect(clock.delay).toBeLessThan(120);
  });
});
