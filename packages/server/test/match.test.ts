import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CloseCode, matchMaker, type Server } from "@colyseus/core";
import { Client, type Room } from "@colyseus/sdk";
import { Ev, MatchState, Msg, packPosition, Phase, ROOM_NAME, unpackPosition, type JoinOptions, type WireEvent } from "@pliegue/protocol";
import { DARDO, GRAPA, Kind, Team } from "@pliegue/sim";
import { createGameServer } from "../src/app.ts";
import type { MatchRoom } from "../src/MatchRoom.ts";

const PORT = 25670;
let server: Server;
const rooms: Room<any, MatchState>[] = [];

async function join(sala: string, options: Partial<JoinOptions> = {}) {
  const room = await new Client(`ws://localhost:${PORT}`).joinOrCreate<MatchState>(ROOM_NAME, { sala, ...options }, MatchState);
  rooms.push(room);
  room.onMessage(Msg.Events, () => {});
  await until(() => room.state.players?.has(room.sessionId) && unit(room, room.sessionId));
  return room;
}

async function until(cond: () => unknown, ms = 3000) {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) throw new Error("Tiempo agotado");
    await new Promise((r) => setTimeout(r, 5));
  }
}

/** El campeón de `player`, tal como lo ve `viewer`; undefined si está en la niebla. */
const unit = (viewer: Room<any, MatchState>, player: string) => viewer.state.units.get(String(viewer.state.players.get(player)?.unit));
const local = (room: Room) => matchMaker.getLocalRoomById(room.roomId) as unknown as MatchRoom;

beforeAll(async () => {
  server = createGameServer();
  await server.listen(PORT);
});
afterAll(async () => {
  await Promise.all(rooms.map((r) => r.leave()));
  await server.gracefullyShutdown(false);
});

describe("sala", () => {
  it("dos amigos con el mismo código juegan juntos, en equipos distintos", async () => {
    const a = await join("abc123", { name: "Ana" });
    const b = await join("abc123", { name: "Berto" });
    expect(b.roomId).toBe(a.roomId);
    await until(() => a.state.players.size === 2);
    const [pa, pb] = [b.state.players.get(a.sessionId)!, b.state.players.get(b.sessionId)!];
    expect([pa.name, pb.name]).toEqual(["Ana", "Berto"]);
    expect(pa.team).not.toBe(pb.team);
  });

  it("otro código es otra sala, y los no válidos se rechazan", async () => {
    const a = await join("sala1");
    const b = await join("sala2");
    expect(a.roomId).not.toBe(b.roomId);
    await expect(join("../x")).rejects.toThrow();
  });

  it("respeta el equipo pedido mientras quepa", async () => {
    const all: Room<any, MatchState>[] = [];
    for (let i = 0; i < 4; i++) all.push(await join("equipos", { team: Team.Bermellon, champion: GRAPA }));
    const teams = all.map((r) => all[3]!.state.players.get(r.sessionId)!.team);
    expect(teams).toEqual([1, 1, 1, 0]);
    expect(unit(all[0]!, all[0]!.sessionId)!.champion).toBe(GRAPA);
  });

  it("no cabe una séptima persona, y no acaba sola en otra sala con el mismo código", async () => {
    for (let i = 0; i < 6; i++) await join("llena");
    await expect(join("llena")).rejects.toThrow("La sala está llena.");
  });

  it("ignora mensajes mal formados sin echar al jugador", async () => {
    const a = await join("basura");
    const bad = [null, 1, "x", [], [1, 2], [1, -5, 3], [1, 70000, 3], [1.5, 2, 3], [1, NaN, 3], { x: 1 }, [1, 9, 1, 1]];
    for (const type of [Msg.Move, Msg.Cast, Msg.Dash]) for (const data of bad) a.send(type, data);
    a.send(Msg.Champion, 99);
    const t = a.state.tick;
    await until(() => a.state.tick > t + 5);
    expect(a.state.heroes.get(a.sessionId)!.ackSeq).toBe(0);
  });

  it("guarda el sitio a quien pierde la conexión", async () => {
    const a = await join("corte");
    const b = await join("corte");
    a.reconnection.minUptime = 0;
    const id = a.sessionId;
    a.connection.close(CloseCode.MAY_TRY_RECONNECT, "corte simulado");
    await until(() => b.state.players.get(id)?.connected === false);
    await until(() => b.state.players.get(id)?.connected === true, 10_000);
    await until(() => unit(a, a.sessionId));
  }, 15_000);
});

describe("partida", () => {
  it("solo recibes lo que ve tu equipo", async () => {
    const a = await join("niebla", { team: Team.Indigo });
    const ally = await join("niebla", { team: Team.Indigo });
    const enemy = await join("niebla", { team: Team.Bermellon });
    await until(() => a.state.players.size === 3);
    expect(unit(a, ally.sessionId)).toBeDefined();
    expect(unit(a, enemy.sessionId)).toBeUndefined();
    expect(a.state.heroes.has(ally.sessionId)).toBe(true);
    expect(a.state.heroes.has(enemy.sessionId)).toBe(false);
    // Las estructuras sí las conoce todo el mundo.
    expect([...a.state.units.values()].filter((u) => u.kind >= Kind.Tower)).toHaveLength(6);

    const { world } = local(a);
    Object.assign(world.heroes.get(enemy.sessionId)!, { x: 800, y: 1400 });
    await until(() => unit(a, enemy.sessionId));
    expect(unpackPosition(unit(ally, enemy.sessionId)!.x)).toBe(800);
    Object.assign(world.heroes.get(enemy.sessionId)!, { x: 5000, y: 1000 });
    await until(() => !unit(a, enemy.sessionId));
    // Al volver a aparecer llegan todos sus datos, no solo los que cambian.
    Object.assign(world.heroes.get(enemy.sessionId)!, { x: 900, y: 1400 });
    await until(() => unit(a, enemy.sessionId));
    expect(unit(a, enemy.sessionId)!.maxHp).toBeGreaterThan(0);
  });

  it("se elige campeón, se juega, alguien gana y se vuelve a la preparación", async () => {
    const a = await join("entera", { team: Team.Indigo, champion: DARDO });
    const b = await join("entera", { team: Team.Bermellon });
    a.send(Msg.Champion, GRAPA);
    await until(() => unit(a, a.sessionId)?.champion === GRAPA);
    a.send(Msg.Start);
    await until(() => b.state.phase === Phase.Live);
    a.send(Msg.Champion, DARDO); // ya no se puede

    const events: WireEvent[] = [];
    b.onMessage(Msg.Events, (list: WireEvent[]) => events.push(...list));
    const room = local(a);
    const { world } = room;
    const me = world.heroes.get(a.sessionId)!;
    const foe = world.heroes.get(b.sessionId)!;
    expect(me.championId).toBe(GRAPA);
    Object.assign(me, { x: 2700, y: 1000 });
    Object.assign(foe, { x: 2800, y: 1000, hp: 30 });
    await until(() => unit(a, b.sessionId));
    a.send(Msg.Attack, [1, foe.id]);
    await until(() => a.state.players.get(a.sessionId)!.kills === 1);
    await until(() => events.some((e) => e[0] === Ev.Kill));
    expect(a.state.players.get(b.sessionId)!.respawnAt).toBeGreaterThan(a.state.tick);
    expect(unit(b, b.sessionId)).toBeUndefined();

    for (const u of world.units.values()) if (u.team === Team.Bermellon && u.kind >= Kind.Tower) u.hp = 0;
    await until(() => b.state.phase === Phase.Over);
    expect(b.state.winner).toBe(Team.Indigo);
    Object.assign(room, { overAt: -1e6 });
    await until(() => b.state.phase === Phase.Waiting);
    await until(() => unit(b, b.sessionId));
    expect(b.state.players.get(a.sessionId)!.kills).toBe(0);
    const x = unit(b, b.sessionId)!.x;
    b.send(Msg.Move, [1, x, packPosition(1400)]);
    await until(() => unit(b, b.sessionId)!.y === packPosition(1400));
  });

  it("los bots se añaden, se quitan, dejan sitio a las personas y juegan", async () => {
    const a = await join("bots", { name: "Ana", team: Team.Indigo });
    const bots = () => [...a.state.players.entries()].filter(([, p]) => p.bot);
    a.send(Msg.AddBot, 7);
    for (const team of [0, 0, 0, 1, 1, 1, 1]) a.send(Msg.AddBot, team);
    await until(() => a.state.players.size === 6);
    expect(bots().map(([, p]) => p.team)).toEqual([0, 0, 1, 1, 1]);
    // No se puede echar a una persona.
    a.send(Msg.KickBot, a.sessionId);
    a.send(Msg.KickBot, bots()[0]![0]);
    a.send(Msg.Level, 9);
    a.send(Msg.Level, 0);
    await until(() => a.state.level === 0 && a.state.players.size === 5);
    expect(a.state.players.has(a.sessionId)).toBe(true);

    const b = await join("bots", { name: "Berto", team: Team.Bermellon });
    await until(() => a.state.players.has(b.sessionId));
    expect(bots().map(([, p]) => p.team)).toEqual([0, 1, 1]);

    a.send(Msg.Start);
    await until(() => a.state.phase === Phase.Live);
    const ally = bots()[0]![1].unit;
    const x = a.state.units.get(String(ally))!.x;
    await until(() => a.state.units.get(String(ally))!.x > x + packPosition(200));

    // Quien llega con la partida empezada ocupa el sitio y el campeón de un bot.
    const c = await join("bots", { name: "Carla" });
    await until(() => a.state.players.has(c.sessionId));
    expect(a.state.players.size).toBe(5);
    expect(bots()).toHaveLength(2);

    // Quien se va deja su campeón a un bot, sin moverlo del sitio.
    const { unit: left } = a.state.players.get(b.sessionId)!;
    await b.leave();
    await until(() => a.state.players.get(b.sessionId)!.bot);
    expect(a.state.players.get(b.sessionId)!.unit).toBe(left);
  }, 15_000);

  it("un bot juega por quien pierde la conexión y le devuelve el control", async () => {
    const a = await join("relevo", { team: Team.Indigo });
    const b = await join("relevo", { team: Team.Indigo });
    a.reconnection.minUptime = 0;
    a.reconnection.minDelay = a.reconnection.maxDelay = 1500;
    b.send(Msg.Start);
    await until(() => a.state.phase === Phase.Live);
    const hero = local(b).world.heroes.get(a.sessionId)!;
    const start = hero.x;
    a.connection.close(CloseCode.MAY_TRY_RECONNECT, "corte simulado");
    await until(() => b.state.players.get(a.sessionId)!.connected === false);
    await until(() => hero.x > start + 100);
    await until(() => b.state.players.get(a.sessionId)!.connected, 10_000);
    await until(() => hero.leg >= hero.path.length);
    await until(() => a.state.heroes.get(a.sessionId)?.ackSeq === hero.ackSeq);
    // Parado hasta que la persona dé una orden, con la numeración siguiente.
    const { x } = hero;
    await new Promise((r) => setTimeout(r, 700));
    expect(hero.x).toBe(x);
    a.send(Msg.Move, [hero.ackSeq + 1, packPosition(x), packPosition(1400)]);
    await until(() => hero.y > 1200);
  }, 20_000);
});
