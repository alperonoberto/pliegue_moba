import type { Slot } from "./champions.ts";
import type { Team } from "./constants.ts";
import type { Unit } from "./unit.ts";

/** Cosas puntuales que el cliente dibuja o anuncia. El estado continuo (vida, posición) va aparte. */
export type GameEvent =
  /** Disparo que persigue a su objetivo. */
  | { readonly type: "shot"; readonly source: Unit; readonly target: Unit }
  /** Golpe cuerpo a cuerpo. */
  | { readonly type: "swing"; readonly source: Unit; readonly target: Unit }
  /** Proyectil en línea recta. */
  | { readonly type: "bolt"; readonly id: number; readonly source: Unit; readonly championId: number; readonly slot: Slot; readonly x: number; readonly y: number; readonly dx: number; readonly dy: number }
  | { readonly type: "boltEnd"; readonly id: number; readonly x: number; readonly y: number; readonly team: Team }
  /** Habilidad de zona, mejora o salto. (x, y) es el centro. */
  | { readonly type: "cast"; readonly source: Unit; readonly championId: number; readonly slot: Slot; readonly x: number; readonly y: number }
  | { readonly type: "damage"; readonly player: string; readonly target: Unit; readonly amount: number }
  | { readonly type: "kill"; readonly killer: Unit | null; readonly victim: Unit }
  | { readonly type: "demolished"; readonly unit: Unit }
  /** Muerte de un súbdito. */
  | { readonly type: "death"; readonly unit: Unit };
