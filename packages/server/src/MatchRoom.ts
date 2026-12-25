import { performance } from "node:perf_hooks";
import { Room, type Client } from "@colyseus/core";
import {
  cleanName, MatchState, MAX_PLAYERS, Msg, parseAttack, parseCast, parseDash, parseMove, parseRoomCode, parseStop,
  Phase, PlayerState, TEAM_SIZE, unpackPosition, type JoinOptions,
} from "@pliegue/protocol";
import { CHAMPIONS, Team, TICK_RATE, ticks, World, type Command, type Slot } from "@pliegue/sim";
import { Broadcast, encodeEvent } from "./broadcast.ts";
import { startFixedLoop } from "./loop.ts";

/** Segundos que se guarda el sitio de quien pierde la conexión. */
const RECONNECT_SECONDS = 60;
/** Tiempo que se muestra el resultado antes de volver a la preparación. */
const RESULT_TIME = ticks(12);

export class MatchRoom extends Room<{ state: MatchState }> {
  override state = new MatchState();
  override maxClients = MAX_PLAYERS;
  override maxMessagesPerSecond = 60;
  /** El estado se envía al terminar cada tick, no con un temporizador aparte: así no se acumula espera. */
  override patchRate = null;

  world = new World({ live: false });
  /** Duración de los últimos ticks, en ms. La usa la prueba de carga. */
  readonly tickTimes: number[] = [];
  private readonly broadcaster = new Broadcast(this.state);
  private stopLoop?: () => void;
  private overAt = 0;

  override onCreate(options: JoinOptions): void {
    if (!parseRoomCode(options?.sala)) throw new Error("Código de sala no válido");

    const on = <T>(type: string, parse: (data: unknown) => T | undefined, toCommand: (data: T) => Command) =>
      this.onMessage(type, (client, raw: unknown) => {
        const data = parse(raw);
        if (data) this.world.command(client.sessionId, toCommand(data));
      });
    on(Msg.Move, parseMove, ([seq, x, y]) => ({ type: "move", seq, x: unpackPosition(x), y: unpackPosition(y) }));
    on(Msg.Stop, parseStop, ([seq]) => ({ type: "stop", seq }));
    on(Msg.Attack, parseAttack, ([seq, target]) => ({ type: "attack", seq, target }));
    on(Msg.Dash, parseDash, ([seq, slot, x, y]) => ({ type: "dash", seq, slot: slot as Slot, x: unpackPosition(x), y: unpackPosition(y) }));
    on(Msg.Cast, parseCast, ([slot, x, y]) => ({ type: "cast", slot: slot as Slot, x: unpackPosition(x), y: unpackPosition(y) }));

    this.onMessage(Msg.Champion, (client, id: unknown) => {
      const player = this.preparing(client);
      if (!player || !Number.isInteger(id) || !CHAMPIONS[id as number] || player.champion === id) return;
      player.champion = id as number;
      this.placeHero(client.sessionId, player);
    });
    this.onMessage(Msg.Start, (client) => {
      if (this.preparing(client)) this.begin(true);
    });

    this.broadcaster.sync(this.world);
    this.stopLoop = startFixedLoop(() => this.tick(), TICK_RATE);
  }

  override onJoin(client: Client, options?: JoinOptions): void {
    let team: Team = this.countTeam(Team.Indigo) <= this.countTeam(Team.Bermellon) ? Team.Indigo : Team.Bermellon;
    const wanted = options?.team;
    if ((wanted === Team.Indigo || wanted === Team.Bermellon) && this.countTeam(wanted) < TEAM_SIZE) team = wanted;
    const champion = options?.champion;
    const player = new PlayerState({
      name: cleanName(options?.name), team,
      champion: Number.isInteger(champion) && CHAMPIONS[champion!] ? champion! : this.countTeam(team) % CHAMPIONS.length,
      unit: 0, connected: true, kills: 0, deaths: 0, respawnAt: 0,
    });
    this.state.players.set(client.sessionId, player);
    client.view = this.broadcaster.views[team];
    this.placeHero(client.sessionId, player);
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
    this.world.removeHero(client.sessionId);
    this.state.players.delete(client.sessionId);
  }

  override onDispose(): void {
    this.stopLoop?.();
  }

  private preparing(client: Client): PlayerState | undefined {
    return this.state.phase === Phase.Waiting ? this.state.players.get(client.sessionId) : undefined;
  }

  private countTeam(team: Team): number {
    let n = 0;
    for (const p of this.state.players.values()) if (p.team === team) n++;
    return n;
  }

  private placeHero(id: string, player: PlayerState): void {
    this.world.removeHero(id);
    this.broadcaster.forgetHero(id);
    player.unit = this.world.addHero(id, player.champion, player.team as Team).id;
    this.broadcaster.sync(this.world);
  }

  private setConnected(id: string, connected: boolean): void {
    const player = this.state.players.get(id);
    if (player) player.connected = connected;
  }

  /** Mundo nuevo con los mismos jugadores: para empezar la partida o para volver a la preparación. */
  private begin(live: boolean): void {
    this.world = new World({ live, tick: this.world.tick, nextId: this.world.nextId });
    this.state.phase = live ? Phase.Live : Phase.Waiting;
    this.state.startTick = this.world.tick;
    for (const [id, player] of this.state.players) {
      player.kills = player.deaths = player.respawnAt = 0;
      this.placeHero(id, player);
    }
  }

  private tick(): void {
    const start = performance.now();
    const { world, state } = this;
    world.step();

    if (world.winner !== null && state.phase === Phase.Live) {
      state.phase = Phase.Over;
      state.winner = world.winner;
      this.overAt = world.tick;
    } else if (state.phase === Phase.Over && world.tick - this.overAt >= RESULT_TIME) {
      this.begin(false);
    }

    // Los sucesos salen antes que el estado: así el cliente aún conoce a quien acaba de caer.
    if (world.events.length > 0) this.sendEvents(world);
    state.tick = this.world.tick;
    for (const h of this.world.heroes.values()) {
      const p = this.state.players.get(h.player)!;
      p.kills = h.kills;
      p.deaths = h.deaths;
      p.respawnAt = h.respawnAt;
    }
    this.broadcaster.sync(this.world);
    this.broadcastPatch();

    this.tickTimes.push(performance.now() - start);
    if (this.tickTimes.length > TICK_RATE * 10) this.tickTimes.shift();
  }

  private sendEvents(world: World): void {
    for (const client of this.clients) {
      const player = this.state.players.get(client.sessionId);
      if (!player) continue;
      const list = [];
      for (const e of world.events) {
        const wire = encodeEvent(world, e, player.team as Team, client.sessionId);
        if (wire) list.push(wire);
      }
      if (list.length > 0) client.send(Msg.Events, list);
    }
  }
}
