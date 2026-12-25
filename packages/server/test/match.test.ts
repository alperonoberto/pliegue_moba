import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Client, type Room } from "@colyseus/sdk";
import { MatchState, Msg, packPosition, ROOM_NAME, unpackPosition } from "@pliegue/protocol";
import { CloseCode, type Server } from "@colyseus/core";
import { createGameServer } from "../src/app.ts";

const PORT = 25670;
let server: Server;
const rooms: Room<any, MatchState>[] = [];

async function join(sala: string, name = "Prueba") {
  const room = await new Client(`ws://localhost:${PORT}`).joinOrCreate<MatchState>(ROOM_NAME, { sala, name }, MatchState);
  rooms.push(room);
  await until(() => room.state.units?.has(room.sessionId));
  return room;
}

async function until(cond: () => unknown, ms = 3000) {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) throw new Error("Tiempo agotado");
    await new Promise((r) => setTimeout(r, 5));
  }
}

beforeAll(async () => {
  server = createGameServer();
  await server.listen(PORT);
});
afterAll(async () => {
  await Promise.all(rooms.map((r) => r.leave()));
  await server.gracefullyShutdown(false);
});

describe("sala de partida", () => {
  it("dos amigos con el mismo código se ven, en equipos distintos", async () => {
    const a = await join("abc123", "Ana");
    const b = await join("abc123", "Berto");
    expect(b.roomId).toBe(a.roomId);
    await until(() => a.state.units.size === 2);
    const ua = b.state.units.get(a.sessionId)!;
    const ub = b.state.units.get(b.sessionId)!;
    expect([ua.name, ub.name]).toEqual(["Ana", "Berto"]);
    expect(ua.team).not.toBe(ub.team);

    const x = unpackPosition(ua.x) + 300;
    a.send(Msg.Move, [1, packPosition(x), ua.y]);
    await until(() => b.state.units.get(a.sessionId)!.x === packPosition(x));
    expect(b.state.units.get(a.sessionId)!.ackSeq).toBe(1);
  });

  it("otro código es otra sala", async () => {
    const a = await join("sala1");
    const b = await join("sala2");
    expect(a.roomId).not.toBe(b.roomId);
  });

  it("rechaza códigos no válidos", async () => {
    await expect(join("../x")).rejects.toThrow();
  });

  it("ignora mensajes mal formados sin echar al jugador", async () => {
    const a = await join("basura");
    for (const bad of [null, 1, "x", [], [1, 2], [1, -5, 3], [1, 70000, 3], [1.5, 2, 3], [1, NaN, 3], { x: 1 }]) a.send(Msg.Move, bad);
    const t = a.state.tick;
    await until(() => a.state.tick > t + 5);
    expect(a.state.units.get(a.sessionId)!.ackSeq).toBe(0);
  });

  it("guarda el sitio a quien pierde la conexión", async () => {
    const a = await join("corte");
    const b = await join("corte");
    a.reconnection.minUptime = 0;
    const id = a.sessionId;
    a.connection.close(CloseCode.MAY_TRY_RECONNECT, "corte simulado");
    await until(() => b.state.units.get(id)?.connected === false);
    await until(() => b.state.units.get(id)?.connected === true, 10_000);
  }, 15_000);
});
