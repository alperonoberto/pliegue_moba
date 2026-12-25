import { Client, type Room } from "@colyseus/sdk";
import { MatchState, Msg, packPosition, parseRoomCode, ROOM_NAME, type JoinOptions } from "@pliegue/protocol";
import type { Difficulty, Point, Slot, Team } from "@pliegue/sim";

const params = new URLSearchParams(location.search);

/** En desarrollo, `?puerto=2568` conecta a través de la red lenta simulada. */
function serverUrl(): string {
  if (!import.meta.env.DEV) return location.origin;
  return `${location.protocol}//${location.hostname}:${params.get("puerto") ?? 2567}`;
}

/** Código de sala del enlace. Si no hay, crea uno y lo pone en la dirección para poder compartirla. */
export function roomCode(): string {
  const current = parseRoomCode(params.get("sala"));
  if (current) return current;
  // Sin vocales ni caracteres que se confundan al leerlos en voz alta.
  const alphabet = "bcdfghjkmnpqrstvwxz23456789";
  const code = Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => alphabet[b % alphabet.length]).join("");
  params.set("sala", code);
  history.replaceState(null, "", `?${params}`);
  return code;
}

export type MatchRoom = Room<any, MatchState>;

export async function joinMatch(options: JoinOptions): Promise<MatchRoom> {
  const room = await new Client(serverUrl()).joinOrCreate<MatchState>(ROOM_NAME, options, MatchState);
  room.reconnection.minUptime = 1000;
  return room;
}

const SEAT_KEY = "pliegue.sitio";

/** Al cerrar o recargar la página, apunta el sitio para poder recuperarlo. Vale solo para esta pestaña. */
export function saveSeat(sala: string, room: MatchRoom): void {
  try {
    sessionStorage.setItem(SEAT_KEY, JSON.stringify([sala, room.reconnectionToken]));
  } catch {}
}

/** Vuelve al sitio que se tenía antes de recargar, o devuelve undefined si no había o ya se ha perdido. */
export async function recoverSeat(sala: string): Promise<MatchRoom | undefined> {
  let token: string | undefined;
  try {
    const [savedSala, saved] = JSON.parse(sessionStorage.getItem(SEAT_KEY) ?? "[]");
    sessionStorage.removeItem(SEAT_KEY);
    if (savedSala === sala) token = saved;
  } catch {}
  if (!token) return undefined;
  // El servidor puede tardar un momento en enterarse de que la página anterior se cerró.
  for (let i = 0; i < 4; i++) {
    try {
      const room = await new Client(serverUrl()).reconnect<MatchState>(token, MatchState);
      room.reconnection.minUptime = 1000;
      return room;
    } catch {
      await new Promise((r) => setTimeout(r, 400));
    }
  }
  return undefined;
}

/** Envía los clics y habilidades, con posiciones ya empaquetadas. */
export const send = {
  move: (room: MatchRoom, seq: number, p: Point) => room.send(Msg.Move, [seq, packPosition(p.x), packPosition(p.y)]),
  stop: (room: MatchRoom, seq: number) => room.send(Msg.Stop, [seq]),
  attack: (room: MatchRoom, seq: number, unit: number) => room.send(Msg.Attack, [seq, unit]),
  dash: (room: MatchRoom, seq: number, slot: Slot, p: Point) => room.send(Msg.Dash, [seq, slot, packPosition(p.x), packPosition(p.y)]),
  cast: (room: MatchRoom, slot: Slot, p: Point) => room.send(Msg.Cast, [slot, packPosition(p.x), packPosition(p.y)]),
  champion: (room: MatchRoom, id: number) => room.send(Msg.Champion, id),
  start: (room: MatchRoom) => room.send(Msg.Start),
  addBot: (room: MatchRoom, team: Team) => room.send(Msg.AddBot, team),
  kickBot: (room: MatchRoom, id: string) => room.send(Msg.KickBot, id),
  level: (room: MatchRoom, level: Difficulty) => room.send(Msg.Level, level),
};
