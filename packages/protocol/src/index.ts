import { schema, t, type SchemaType } from "@colyseus/schema";

export * from "./events.ts";

export const ROOM_NAME = "partida";
export const TEAM_SIZE = 3;
export const MAX_PLAYERS = TEAM_SIZE * 2;
export const MAX_NAME_LENGTH = 16;

/**
 * Las posiciones viajan como enteros de 16 bits con 1/8 de unidad de precisión.
 * Ocupan 2 bytes por eje, frente a los 8 de un número normal de JavaScript.
 */
export const POSITION_SCALE = 8;
export const packPosition = (v: number): number => Math.round(v * POSITION_SCALE);
export const unpackPosition = (v: number): number => v / POSITION_SCALE;

/** Lo que se sabe de una unidad a la vista. */
export const UnitState = schema(
  {
    kind: t.uint8(),
    team: t.uint8(),
    champion: t.uint8(),
    x: t.uint16(),
    y: t.uint16(),
    hp: t.uint16(),
    maxHp: t.uint16(),
    shield: t.uint16(),
    flags: t.uint8(),
  },
  "UnitState",
);
export type UnitState = SchemaType<typeof UnitState>;

/** Bits de `UnitState.flags`. */
export const Flag = { Rooted: 1, Slowed: 2, Hasted: 4, Protected: 8 } as const;

/** Datos de un jugador que conoce toda la sala. */
export const PlayerState = schema(
  {
    name: t.string(),
    team: t.uint8(),
    champion: t.uint8(),
    unit: t.uint32(),
    connected: t.boolean(),
    /** Lo maneja el ordenador. */
    bot: t.boolean(),
    kills: t.uint16(),
    deaths: t.uint16(),
    /** Tick de reaparición; 0 si está vivo. */
    respawnAt: t.uint32(),
  },
  "PlayerState",
);
export type PlayerState = SchemaType<typeof PlayerState>;

/** Datos de un campeón que solo recibe su equipo. */
export const HeroState = schema(
  {
    /** Última orden aplicada y tick en que se aplicó. El cliente los usa para corregir su predicción. */
    ackSeq: t.uint32(),
    ackTick: t.uint32(),
    speed: t.uint16(),
    /** Final del salto en curso, o 0, 0 si no está saltando. */
    dashX: t.uint16(),
    dashY: t.uint16(),
    /** Tick en que cada habilidad vuelve a estar lista. */
    ready0: t.uint32(),
    ready1: t.uint32(),
    ready2: t.uint32(),
    ready3: t.uint32(),
  },
  "HeroState",
);
export type HeroState = SchemaType<typeof HeroState>;

export const Phase = { Waiting: 0, Live: 1, Over: 2 } as const;
export type Phase = (typeof Phase)[keyof typeof Phase];

/**
 * Los mapas con `.view()` pasan por la niebla: cada equipo recibe solo lo que el servidor añade
 * a su vista. Lo que tu equipo no ve no llega a tu navegador.
 */
export const MatchState = schema(
  {
    tick: t.uint32().default(0),
    phase: t.uint8().default(Phase.Waiting),
    startTick: t.uint32().default(0),
    winner: t.uint8().default(0),
    /** Nivel de los bots (`Difficulty`). */
    level: t.uint8().default(1),
    players: t.map(PlayerState),
    /** Clave: identificador de la unidad. */
    units: t.map(UnitState).view(),
    /** Clave: sesión del jugador. */
    heroes: t.map(HeroState).view(),
  },
  "MatchState",
);
export type MatchState = SchemaType<typeof MatchState>;

/** Mensajes del cliente al servidor. Nombres cortos: viajan en cada orden. */
export const Msg = {
  Move: "m",
  Stop: "s",
  Attack: "a",
  Dash: "d",
  Cast: "c",
  /** Antes de empezar: elegir campeón y dar comienzo a la partida. */
  Champion: "k",
  Start: "g",
  /** Antes de empezar: añadir un bot a un equipo, quitarlo y elegir su nivel. */
  AddBot: "b",
  KickBot: "x",
  Level: "l",
  /** Del servidor al cliente: lo ocurrido en un tick. */
  Events: "e",
} as const;

export interface JoinOptions {
  /** Código de sala que se comparte en el enlace. */
  sala: string;
  name?: string;
  /** Preferencias. Para cambiar de equipo se sale y se vuelve a entrar: así la niebla empieza de cero. */
  team?: number;
  champion?: number;
}

const LIMITS = { u32: 0xffffffff, u16: 0xffff, slot: 3 } as const;
type Field = keyof typeof LIMITS;

/** Comprueba que un mensaje es una lista de enteros con la forma esperada. Nunca se confía en el cliente. */
function parser<const F extends readonly Field[]>(...fields: F) {
  return (data: unknown): { [K in keyof F]: number } | undefined => {
    if (!Array.isArray(data) || data.length !== fields.length) return undefined;
    for (let i = 0; i < fields.length; i++) {
      const v: unknown = data[i];
      if (!Number.isInteger(v) || (v as number) < 0 || (v as number) > LIMITS[fields[i]!]) return undefined;
    }
    return data as { [K in keyof F]: number };
  };
}

/** [orden, x, y] */
export const parseMove = parser("u32", "u16", "u16");
/** [orden] */
export const parseStop = parser("u32");
/** [orden, unidad] */
export const parseAttack = parser("u32", "u32");
/** [orden, habilidad, x, y] */
export const parseDash = parser("u32", "slot", "u16", "u16");
/** [habilidad, x, y] */
export const parseCast = parser("slot", "u16", "u16");

export function parseRoomCode(value: unknown): string | undefined {
  return typeof value === "string" && /^[a-z0-9]{3,12}$/.test(value) ? value : undefined;
}

export function cleanName(value: unknown): string {
  const name = typeof value === "string" ? value.replace(/\p{C}/gu, "").trim().slice(0, MAX_NAME_LENGTH) : "";
  return name || "Sin nombre";
}
