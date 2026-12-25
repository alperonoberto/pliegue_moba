import { Client, type Room } from "@colyseus/sdk";
import { MatchState, Msg, packPosition, parseRoomCode, ROOM_NAME, type JoinOptions, type MovePayload, type StopPayload } from "@pliegue/protocol";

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

export function sendMove(room: MatchRoom, seq: number, target: { x: number; y: number }): void {
  room.send(Msg.Move, [seq, packPosition(target.x), packPosition(target.y)] satisfies MovePayload);
}

export function sendStop(room: MatchRoom, seq: number): void {
  room.send(Msg.Stop, [seq] satisfies StopPayload);
}
