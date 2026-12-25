import { schema, t, type SchemaType } from "@colyseus/schema";

export const ROOM_NAME = "partida";
export const MAX_PLAYERS = 6;
export const MAX_NAME_LENGTH = 16;

/**
 * Las posiciones viajan como enteros de 16 bits con 1/8 de unidad de precisión.
 * Ocupan 2 bytes por eje, frente a los 8 de un número normal de JavaScript.
 */
export const POSITION_SCALE = 8;
export const packPosition = (v: number): number => Math.round(v * POSITION_SCALE);
export const unpackPosition = (v: number): number => v / POSITION_SCALE;

export const UnitState = schema(
  {
    name: t.string(),
    team: t.uint8(),
    x: t.uint16(),
    y: t.uint16(),
    connected: t.boolean(),
    /** Última orden aplicada y tick en que se aplicó. El cliente los usa para corregir su predicción. */
    ackSeq: t.uint32(),
    ackTick: t.uint32(),
  },
  "UnitState",
);
export type UnitState = SchemaType<typeof UnitState>;

export const MatchState = schema(
  {
    tick: t.uint32().default(0),
    units: t.map(UnitState),
  },
  "MatchState",
);
export type MatchState = SchemaType<typeof MatchState>;

/** Mensajes del cliente al servidor. Nombres cortos: viajan en cada orden. */
export const Msg = { Move: "m", Stop: "s" } as const;
/** [número de orden, x empaquetada, y empaquetada] */
export type MovePayload = readonly [seq: number, x: number, y: number];
export type StopPayload = readonly [seq: number];

export interface JoinOptions {
  /** Código de sala que se comparte en el enlace. */
  sala: string;
  name?: string;
}

const isUint = (v: unknown, max: number): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= max;

export function parseMove(data: unknown): MovePayload | undefined {
  if (!Array.isArray(data) || data.length !== 3) return undefined;
  const [seq, x, y] = data as unknown[];
  return isUint(seq, 0xffffffff) && isUint(x, 0xffff) && isUint(y, 0xffff) ? [seq, x, y] : undefined;
}

export function parseStop(data: unknown): StopPayload | undefined {
  if (!Array.isArray(data) || data.length !== 1) return undefined;
  const [seq] = data as unknown[];
  return isUint(seq, 0xffffffff) ? [seq] : undefined;
}

export function parseRoomCode(value: unknown): string | undefined {
  return typeof value === "string" && /^[a-z0-9]{3,12}$/.test(value) ? value : undefined;
}

export function cleanName(value: unknown): string {
  const name = typeof value === "string" ? value.replace(/\p{C}/gu, "").trim().slice(0, MAX_NAME_LENGTH) : "";
  return name || "Sin nombre";
}
