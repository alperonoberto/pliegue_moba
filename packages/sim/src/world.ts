import { createBody, moveTo, stepBody, stop, type Body } from "./body.ts";
import { DT, HERO_SPEED, type Team } from "./constants.ts";
import type { GameMap } from "./map.ts";
import { NavGrid } from "./nav.ts";

export interface Unit extends Body {
  readonly id: string;
  readonly team: Team;
  /** Número de la última orden aplicada. */
  ackSeq: number;
  /** Tick en el que estaba el mundo cuando se aplicó esa orden. */
  ackTick: number;
}

export type Command =
  | { readonly type: "move"; readonly seq: number; readonly x: number; readonly y: number }
  | { readonly type: "stop"; readonly seq: number };

/** Estado completo de una partida. No sabe nada de red, gráficos ni relojes. */
export class World {
  tick = 0;
  readonly nav: NavGrid;
  readonly units = new Map<string, Unit>();
  private readonly pending = new Map<string, Command>();

  constructor(readonly map: GameMap) {
    this.nav = new NavGrid(map);
  }

  addUnit(id: string, team: Team): Unit {
    let mates = 0;
    for (const u of this.units.values()) if (u.team === team) mates++;
    const spawns = this.map.spawns[team];
    const spawn = spawns[mates % spawns.length]!;
    const unit: Unit = {
      ...createBody(spawn.x, spawn.y, HERO_SPEED),
      id,
      team,
      ackSeq: 0,
      ackTick: this.tick,
    };
    this.units.set(id, unit);
    return unit;
  }

  removeUnit(id: string): void {
    this.units.delete(id);
    this.pending.delete(id);
  }

  /** Encola una orden para el próximo tick. Si llegan varias, vale la más reciente. */
  command(id: string, cmd: Command): void {
    const unit = this.units.get(id);
    if (!unit) return;
    if (cmd.seq <= (this.pending.get(id)?.seq ?? unit.ackSeq)) return;
    this.pending.set(id, cmd);
  }

  step(): void {
    for (const [id, cmd] of this.pending) {
      const unit = this.units.get(id)!;
      if (cmd.type === "move") moveTo(unit, this.nav, cmd.x, cmd.y);
      else stop(unit);
      unit.ackSeq = cmd.seq;
      unit.ackTick = this.tick;
    }
    this.pending.clear();
    for (const unit of this.units.values()) stepBody(unit, DT);
    this.tick++;
  }
}
