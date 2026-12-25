/**
 * Mide el servidor en el peor caso de un 3v3: los 6 campeones peleando en el centro con
 * habilidades, rodeados de 54 súbditos que se reponen al caer. Uso: pnpm carga
 */
import type { Socket } from "node:net";
import { matchMaker } from "@colyseus/core";
import { Client, type Room } from "@colyseus/sdk";
import { MatchState, MAX_PLAYERS, Msg, ROOM_NAME } from "@pliegue/protocol";
import { isMinion, Kind, Team, type Slot } from "@pliegue/sim";
import { createGameServer } from "../src/app.ts";
import type { MatchRoom } from "../src/MatchRoom.ts";

const PORT = 25680;
const MINIONS = 54;
const SECONDS = 10;
const MAX_KB_PER_SECOND = 25;
const MAX_TICK_MS = 5;

const server = createGameServer();
await server.listen(PORT);

const players: Room<any, MatchState>[] = [];
for (let i = 0; i < MAX_PLAYERS; i++)
  players.push(await new Client(`ws://localhost:${PORT}`).joinOrCreate<MatchState>(ROOM_NAME, { sala: "carga" }, MatchState));

for (const p of players) p.onMessage(Msg.Events, () => {});
players[0]!.send(Msg.Start);
await new Promise((r) => setTimeout(r, 200));

const room = matchMaker.getLocalRoomById(players[0]!.roomId) as unknown as MatchRoom;
const { world } = room;
const around = (v: number, spread: number) => v + (Math.random() - 0.5) * spread;
const packed = (x: number, y: number) => [Math.round(x * 8), Math.round(y * 8)] as const;

const fight = () => {
  let minions = 0;
  for (const u of world.units.values()) if (isMinion(u.kind)) minions++;
  for (; minions < MINIONS; minions++) {
    const team = minions % 2 ? Team.Indigo : Team.Bermellon;
    world.spawnMinion([Kind.Melee, Kind.Ranged, Kind.Siege][minions % 3] as 1 | 2 | 3, team, 2800 + (team ? 300 : -300), around(1000, 600));
  }
  for (const h of world.heroes.values()) {
    h.hp = h.maxHp;
    if (Math.abs(h.x - 2800) > 900) Object.assign(h, { x: around(2800, 600), y: around(1000, 500), dash: null });
  }
};
fight();
setInterval(fight, 100);

let seq = 0;
setInterval(() => {
  seq++;
  for (const p of players) {
    const [x, y] = packed(around(2800, 900), around(1000, 700));
    p.send(Msg.Move, [seq, x, y]);
    p.send(Msg.Cast, [(seq % 4) as Slot, x, y]);
  }
}, 150);

const sent = () => room.clients.map((c) => (c.ref as unknown as { _socket: Socket })._socket.bytesWritten);
await new Promise((r) => setTimeout(r, 2000));
const before = sent();
room.tickTimes.length = 0;
const cpu = process.cpuUsage();
await new Promise((r) => setTimeout(r, SECONDS * 1000));

const kbps = Math.max(...sent().map((b, i) => (b - before[i]!) / 1024 / SECONDS));
const ticks = room.tickTimes.toSorted((a, b) => a - b);
const p = (q: number) => ticks[Math.floor((ticks.length - 1) * q)]!;
const used = process.cpuUsage(cpu);

console.log(`Unidades: ${world.units.size} en el servidor, ${players[0]!.state.units.size} a la vista de un jugador`);
console.log(`Bajada por jugador: ${kbps.toFixed(1)} KB/s (límite ${MAX_KB_PER_SECOND})`);
console.log(`Tick: mediana ${p(0.5).toFixed(2)} ms, p99 ${p(0.99).toFixed(2)} ms, máximo ${p(1).toFixed(2)} ms (límite p99 ${MAX_TICK_MS})`);
console.log(`CPU, con los 6 clientes incluidos: ${((used.user + used.system) / 1e4 / SECONDS).toFixed(0)} % de un núcleo`);
process.exit(kbps <= MAX_KB_PER_SECOND && p(0.99) <= MAX_TICK_MS ? 0 : 1);
