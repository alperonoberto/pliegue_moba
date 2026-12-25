import { performance } from "node:perf_hooks";
import { matchMaker, Room, type Client } from "@colyseus/core";
import {
  cleanName, MatchState, MAX_PLAYERS, Msg, parseAttack, parseCast, parseDash, parseMove, parseRoomCode, parseStop,
  Phase, PlayerState, ROOM_NAME, TEAM_SIZE, unpackPosition, type JoinOptions,
} from "@pliegue/protocol";
import { Bot, CHAMPIONS, Difficulty, enemyOf, Team, TICK_RATE, ticks, World, type Command, type Slot } from "@pliegue/sim";
import { Broadcast, encodeEvent } from "./broadcast.ts";
import { startFixedLoop } from "./loop.ts";

/** Segundos que se guarda el sitio de quien pierde la conexión. */
const RECONNECT_SECONDS = 60;
/** Salas a la vez en un proceso. Más allá, los ticks de unas retrasarían a las otras. */
const MAX_ROOMS = Number(process.env.MAX_SALAS ?? 20);
const BOT_NAMES = ["Folio", "Confeti", "Sobre", "Cuartilla", "Cartulina", "Posavasos"];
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
  /** Quien juega solo: los bots de la sala y los sustitutos de jugadores sin conexión. */
  private readonly bots = new Map<string, Bot>();
  private nextBot = 0;
  private stopLoop?: () => void;
  private overAt = 0;

  override async onCreate(options: JoinOptions): Promise<void> {
    const sala = parseRoomCode(options?.sala);
    if (!sala) throw new Error("El código de sala no es válido.");
    if (matchMaker.stats.local.roomCount >= MAX_ROOMS) throw new Error("El servidor está completo. Prueba dentro de un rato.");
    // Colyseus abre otra sala cuando la primera está llena. Con el mismo código, eso separaría a los amigos.
    if ((await matchMaker.query({ name: ROOM_NAME, sala })).length > 0) throw new Error("La sala está llena.");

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

    this.onMessage(Msg.AddBot, (client, team: unknown) => {
      if (!this.preparing(client) || (team !== Team.Indigo && team !== Team.Bermellon) || this.count(team) >= TEAM_SIZE) return;
      this.addBot(team);
    });
    this.onMessage(Msg.KickBot, (client, id: unknown) => {
      if (this.preparing(client) && typeof id === "string" && this.state.players.get(id)?.bot) this.remove(id);
    });
    this.onMessage(Msg.Level, (client, level: unknown) => {
      if (this.preparing(client) && (level === Difficulty.Easy || level === Difficulty.Normal)) this.state.level = level;
    });

    this.broadcaster.sync(this.world);
    this.stopLoop = startFixedLoop(() => this.tick(), TICK_RATE);
  }

  override onJoin(client: Client, options?: JoinOptions): void {
    const { champion: wantedChampion, team: wantedTeam } = options ?? {};
    const team = this.pickTeam(wantedTeam);
    let champion = Number.isInteger(wantedChampion) && CHAMPIONS[wantedChampion!] ? wantedChampion! : this.count(team) % CHAMPIONS.length;
    // Las personas tienen preferencia: ocupan el sitio de un bot si no queda otro o si ya se está jugando.
    const bot = this.findBot(team);
    if (bot && (this.state.phase !== Phase.Waiting || this.count(team) >= TEAM_SIZE)) {
      if (this.state.phase !== Phase.Waiting) champion = this.state.players.get(bot)!.champion;
      this.remove(bot);
    }
    this.addPlayer(client.sessionId, cleanName(options?.name), team, champion, false);
    client.view = this.broadcaster.views[team];
  }

  override async onDrop(client: Client): Promise<void> {
    this.setConnected(client.sessionId, false);
    // Mientras vuelve, un bot juega por esa persona para no dejar cojo a su equipo.
    if (this.state.phase === Phase.Live) this.bots.set(client.sessionId, this.createBot(client.sessionId, Difficulty.Normal));
    // Si no vuelve a tiempo se rechaza y Colyseus llama a onLeave.
    await this.allowReconnection(client, RECONNECT_SECONDS).catch(() => {});
  }

  override onReconnect(client: Client): void {
    this.setConnected(client.sessionId, true);
    const hero = this.world.heroes.get(client.sessionId);
    if (this.bots.delete(client.sessionId) && hero) this.world.command(client.sessionId, { type: "stop", seq: hero.ackSeq + 1 });
  }

  override onLeave(client: Client): void {
    const player = this.state.players.get(client.sessionId);
    if (!player) return;
    if (this.state.phase !== Phase.Live) {
      this.remove(client.sessionId);
      return;
    }
    // A mitad de partida, un bot se queda con su campeón.
    player.bot = player.connected = true;
    this.bots.set(client.sessionId, this.createBot(client.sessionId, Difficulty.Normal));
  }

  override onDispose(): void {
    this.stopLoop?.();
  }

  private preparing(client: Client): PlayerState | undefined {
    return this.state.phase === Phase.Waiting ? this.state.players.get(client.sessionId) : undefined;
  }

  private count(team: Team, onlyPeople = false): number {
    let n = 0;
    for (const p of this.state.players.values()) if (p.team === team && !(onlyPeople && p.bot)) n++;
    return n;
  }

  /** El equipo pedido si caben más personas; si no, el que tenga menos. A mitad de partida, uno con bots. */
  private pickTeam(wanted: unknown): Team {
    if ((wanted === Team.Indigo || wanted === Team.Bermellon) && this.count(wanted, true) < TEAM_SIZE) return wanted;
    const fewer = this.count(Team.Indigo, true) <= this.count(Team.Bermellon, true) ? Team.Indigo : Team.Bermellon;
    const other = enemyOf(fewer);
    return this.state.phase !== Phase.Waiting && !this.findBot(fewer) && this.findBot(other) ? other : fewer;
  }

  private findBot(team: Team): string | undefined {
    for (const [id, p] of this.state.players) if (p.bot && p.team === team) return id;
    return undefined;
  }

  private addBot(team: Team): void {
    const taken = new Set([...this.state.players.values()].map((p) => p.name));
    const name = BOT_NAMES.find((n) => !taken.has(n)) ?? "Bot";
    this.addPlayer(`bot${this.nextBot++}`, name, team, this.count(team) % CHAMPIONS.length, true);
  }

  private addPlayer(id: string, name: string, team: Team, champion: number, bot: boolean): PlayerState {
    const player = new PlayerState({ name, team, champion, bot, unit: 0, connected: true, kills: 0, deaths: 0, respawnAt: 0 });
    this.state.players.set(id, player);
    this.placeHero(id, player);
    return player;
  }

  private remove(id: string): void {
    this.bots.delete(id);
    this.world.removeHero(id);
    this.state.players.delete(id);
  }

  private createBot(id: string, level: Difficulty): Bot {
    return new Bot(id, level, Math.random);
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
    this.bots.clear();
    for (const [id, player] of this.state.players) {
      player.kills = player.deaths = player.respawnAt = 0;
      this.placeHero(id, player);
      if (!live) continue;
      if (player.bot) this.bots.set(id, this.createBot(id, this.state.level as Difficulty));
      else if (!player.connected) this.bots.set(id, this.createBot(id, Difficulty.Normal));
    }
  }

  private tick(): void {
    const start = performance.now();
    const { world, state } = this;
    for (const bot of this.bots.values()) bot.think(world);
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
