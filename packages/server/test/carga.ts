/**
 * Mide el servidor con el volumen de una partida 3v3 completa: 6 jugadores dando órdenes
 * sin parar y 60 unidades más en movimiento. Uso: pnpm carga
 */
import type { Socket } from "node:net";
import { matchMaker } from "@colyseus/core";
import { Client, type Room } from "@colyseus/sdk";
import { MatchState, MAX_PLAYERS, Msg, ROOM_NAME } from "@pliegue/protocol";
import { TEST_MAP } from "@pliegue/sim";
import { createGameServer } from "../src/app.ts";
import type { MatchRoom } from "../src/MatchRoom.ts";

const PORT = 25680;
const EXTRA_UNITS = 60;
const SECONDS = 15;
const MAX_KB_PER_SECOND = 25;
const MAX_TICK_MS = 5;

const server = createGameServer();
await server.listen(PORT);

const players: Room<any, MatchState>[] = [];
for (let i = 0; i < MAX_PLAYERS; i++)
  players.push(await new Client(`ws://localhost:${PORT}`).joinOrCreate<MatchState>(ROOM_NAME, { sala: "carga" }, MatchState));

const room = matchMaker.getLocalRoomById(players[0]!.roomId) as unknown as MatchRoom;
const extras = Array.from({ length: EXTRA_UNITS }, (_, i) => room.spawn(`extra${i}`, "").id);

const randomX = () => Math.floor(Math.random() * TEST_MAP.width);
const randomY = () => Math.floor(Math.random() * TEST_MAP.height);
let seq = 0;
setInterval(() => {
  seq++;
  for (const p of players) p.send(Msg.Move, [seq, randomX() * 8, randomY() * 8]);
}, 150);
const wander = () => {
  seq++;
  for (const id of extras) room.world.command(id, { type: "move", seq, x: randomX(), y: randomY() });
};
wander();
setInterval(wander, 3000);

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

console.log(`Unidades: ${room.world.units.size}`);
console.log(`Bajada por jugador: ${kbps.toFixed(1)} KB/s (límite ${MAX_KB_PER_SECOND})`);
console.log(`Tick: mediana ${p(0.5).toFixed(2)} ms, p99 ${p(0.99).toFixed(2)} ms, máximo ${p(1).toFixed(2)} ms (límite p99 ${MAX_TICK_MS})`);
console.log(`CPU, con los 6 clientes incluidos: ${((used.user + used.system) / 1e4 / SECONDS).toFixed(0)} % de un núcleo`);
process.exit(kbps <= MAX_KB_PER_SECOND && p(0.99) <= MAX_TICK_MS ? 0 : 1);
