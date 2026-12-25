import { describe, expect, it } from "vitest";
import { DT, DT_MS } from "@pliegue/sim";
import { RenderClock, Track } from "../src/net/interpolation.ts";
import { Link, rng } from "./util.ts";

const SPEED = 350;

describe("interpolación", () => {
  it("mueve a los demás con fluidez aunque los paquetes lleguen irregulares", () => {
    const rand = rng(9);
    const link = new Link<number>(50, 30, rand);
    const clock = new RenderClock();
    const track = new Track();
    const p = { x: 0, y: 0 };
    const speed = SPEED * DT; // unidades por tick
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
    const ideal = (SPEED * 16) / 1000;
    const bad = steps.filter((s) => Math.abs(s - ideal) > ideal * 0.25).length;
    expect(bad / steps.length).toBeLessThan(0.01);
    expect(clock.delay).toBeLessThan(120);
  });
});
