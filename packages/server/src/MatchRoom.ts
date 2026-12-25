import { performance } from "node:perf_hooks";
import { Room, type Client } from "@colyseus/core";
import {
  cleanName,
  MatchState,
  MAX_PLAYERS,
  Msg,
  packPosition,
  parseMove,
  parseRoomCode,
  parseStop,
  unpackPosition,
  UnitState,
  type JoinOptions,
} from "@pliegue/protocol";
import { Team, TEST_MAP, TICK_RATE, World, type Unit } from "@pliegue/sim";
import { startFixedLoop } from "./loop.ts";

/** Segundos que se guarda el sitio de quien pierde la conexión. */
const RECONNECT_SECONDS = 30;

export class MatchRoom extends Room<{ state: MatchState }> {
  override state = new MatchState();
  override maxClients = MAX_PLAYERS;
  override maxMessagesPerSecond = 60;
  /** El estado se envía al terminar cada tick, no con un temporizador aparte: así no se acumula espera. */
  override patchRate = null;

  readonly world = new World(TEST_MAP);
  /** Duración de los últimos ticks, en ms. La usa la prueba de carga. */
  readonly tickTimes: number[] = [];
  private stopLoop?: () => void;

  override onCreate(options: JoinOptions): void {
    if (!parseRoomCode(options?.sala)) throw new Error("Código de sala no válido");

    this.onMessage(Msg.Move, (client, data: unknown) => {
      const move = parseMove(data);
      if (!move) return;
      this.world.command(client.sessionId, {
        type: "move",
        seq: move[0],
        x: unpackPosition(move[1]),
        y: unpackPosition(move[2]),
      });
    });
    this.onMessage(Msg.Stop, (client, data: unknown) => {
      const stop = parseStop(data);
      if (stop) this.world.command(client.sessionId, { type: "stop", seq: stop[0] });
    });

    this.stopLoop = startFixedLoop(() => this.tick(), TICK_RATE);
  }

  override onJoin(client: Client, options?: JoinOptions): void {
    this.spawn(client.sessionId, cleanName(options?.name));
  }

  override async onDrop(client: Client): Promise<void> {
    this.setConnected(client.sessionId, false);
    // Si no vuelve a tiempo se rechaza y Colyseus llama a onLeave.
    await this.allowReconnection(client, RECONNECT_SECONDS).catch(() => {});
  }

  override onReconnect(client: Client): void {
    this.setConnected(client.sessionId, true);
  }

  override onLeave(client: Client): void {
    this.world.removeUnit(client.sessionId);
    this.state.units.delete(client.sessionId);
  }

  override onDispose(): void {
    this.stopLoop?.();
  }

  /** Añade una unidad al equipo con menos jugadores. */
  spawn(id: string, name: string): Unit {
    let balance = 0;
    for (const u of this.world.units.values()) balance += u.team === Team.Indigo ? 1 : -1;
    const unit = this.world.addUnit(id, balance <= 0 ? Team.Indigo : Team.Bermellon);
    this.state.units.set(
      id,
      new UnitState({
        name,
        team: unit.team,
        x: packPosition(unit.x),
        y: packPosition(unit.y),
        connected: true,
        ackSeq: unit.ackSeq,
        ackTick: unit.ackTick,
      }),
    );
    return unit;
  }

  private setConnected(id: string, connected: boolean): void {
    const unit = this.state.units.get(id);
    if (unit) unit.connected = connected;
  }

  private tick(): void {
    const start = performance.now();
    this.world.step();
    this.state.tick = this.world.tick;
    for (const unit of this.world.units.values()) {
      const s = this.state.units.get(unit.id)!;
      s.x = packPosition(unit.x);
      s.y = packPosition(unit.y);
      s.ackSeq = unit.ackSeq;
      s.ackTick = unit.ackTick;
    }
    this.broadcastPatch();
    this.tickTimes.push(performance.now() - start);
    if (this.tickTimes.length > TICK_RATE * 10) this.tickTimes.shift();
  }
}
