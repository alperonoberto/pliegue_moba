/**
 * Sucesos puntuales, como listas de números para que ocupen poco.
 * El primer elemento dice de qué tipo es cada uno.
 */
export const Ev = { Shot: 0, Swing: 1, Bolt: 2, BoltEnd: 3, Cast: 4, Damage: 5, Kill: 6, Demolished: 7, Death: 8 } as const;

export type WireEvent =
  /** Disparo que persigue a su objetivo. Incluye el origen por si quien dispara está en la niebla. */
  | [type: typeof Ev.Shot, source: number, target: number, x: number, y: number]
  | [type: typeof Ev.Swing, source: number, target: number]
  /** Proyectil recto. La dirección va multiplicada por DIRECTION_SCALE. */
  | [type: typeof Ev.Bolt, id: number, champion: number, slot: number, team: number, x: number, y: number, dx: number, dy: number]
  | [type: typeof Ev.BoltEnd, id: number, x: number, y: number]
  | [type: typeof Ev.Cast, source: number, champion: number, slot: number, team: number, x: number, y: number]
  /** Daño que ha hecho el jugador que lo recibe. */
  | [type: typeof Ev.Damage, target: number, amount: number]
  /** `killer` es 0 si no fue un campeón. */
  | [type: typeof Ev.Kill, killer: number, victim: number]
  | [type: typeof Ev.Demolished, unit: number, kind: number, team: number]
  | [type: typeof Ev.Death, unit: number];

export const DIRECTION_SCALE = 1000;
