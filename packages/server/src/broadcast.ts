import { StateView } from "@colyseus/schema";
import { DIRECTION_SCALE, Ev, Flag, HeroState, packPosition, UnitState, type MatchState, type WireEvent } from "@pliegue/protocol";
import { CHAMPIONS, isHero, Team, type GameEvent, type Hero, type Unit, type World } from "@pliegue/sim";

const TEAMS = [Team.Indigo, Team.Bermellon] as const;

/**
 * Copia el mundo al estado que se envía, aplicando la niebla.
 *
 * Cada equipo comparte una vista, así que Colyseus codifica los cambios una vez por equipo y
 * no una vez por jugador.
 */
export class Broadcast {
  readonly views: Record<Team, StateView> = { [Team.Indigo]: new StateView(), [Team.Bermellon]: new StateView() };
  private readonly units = new Map<number, { state: UnitState; shown: [boolean, boolean] }>();
  private readonly heroes = new Map<string, HeroState>();

  constructor(private readonly state: MatchState) {}

  sync(world: World): void {
    for (const [id, entry] of this.units) {
      if (world.units.has(id)) continue;
      for (const team of TEAMS) this.show(entry, team, false);
      this.state.units.delete(String(id));
      this.units.delete(id);
    }
    for (const u of world.units.values()) this.syncUnit(world, u);

    for (const [player, state] of this.heroes) {
      if (world.heroes.has(player)) continue;
      for (const team of TEAMS) this.views[team].remove(state);
      this.state.heroes.delete(player);
      this.heroes.delete(player);
    }
    for (const h of world.heroes.values()) this.syncHero(world, h);
  }

  private syncUnit(world: World, u: Unit): void {
    let entry = this.units.get(u.id);
    if (!entry) {
      const state = new UnitState({
        kind: u.kind, team: u.team, champion: isHero(u) ? u.championId : 0,
        x: packPosition(u.x), y: packPosition(u.y),
        hp: Math.ceil(u.hp), maxHp: u.maxHp, shield: 0, flags: 0,
      });
      entry = { state, shown: [false, false] };
      this.units.set(u.id, entry);
      this.state.units.set(String(u.id), state);
    }
    const s = entry.state;
    s.x = packPosition(u.x);
    s.y = packPosition(u.y);
    s.hp = Math.ceil(u.hp);
    s.shield = Math.ceil(u.shield);
    s.flags =
      (u.rootedUntil > world.tick ? Flag.Rooted : 0) |
      (u.slowedUntil > world.tick ? Flag.Slowed : 0) |
      (isHero(u) && u.hastedUntil > world.tick ? Flag.Hasted : 0) |
      (world.isProtected(u) ? Flag.Protected : 0);
    for (const team of TEAMS) this.show(entry, team, world.canSee(team, u));
  }

  private show(entry: { state: UnitState; shown: [boolean, boolean] }, team: Team, visible: boolean): void {
    if (entry.shown[team] === visible) return;
    entry.shown[team] = visible;
    if (visible) this.views[team].add(entry.state);
    else this.views[team].remove(entry.state);
  }

  private syncHero(world: World, h: Hero): void {
    let s = this.heroes.get(h.player);
    if (!s) {
      s = new HeroState({ ackSeq: 0, ackTick: h.ackTick, speed: 0, dashX: 0, dashY: 0, ready0: 0, ready1: 0, ready2: 0, ready3: 0 });
      this.heroes.set(h.player, s);
      this.state.heroes.set(h.player, s);
      this.views[h.team].add(s);
    }
    s.ackSeq = h.ackSeq;
    s.ackTick = h.ackTick;
    s.speed = Math.round(world.speedOf(h));
    s.dashX = h.dash ? packPosition(h.dash.x) : 0;
    s.dashY = h.dash ? packPosition(h.dash.y) : 0;
    [s.ready0, s.ready1, s.ready2, s.ready3] = h.ready;
  }

  /** Quita un campeón para volver a crearlo, por ejemplo al cambiar de equipo. */
  forgetHero(player: string): void {
    const state = this.heroes.get(player);
    if (!state) return;
    for (const team of TEAMS) this.views[team].remove(state);
    this.state.heroes.delete(player);
    this.heroes.delete(player);
  }
}

/** Traduce un suceso para un jugador, o devuelve null si no le corresponde verlo. */
export function encodeEvent(world: World, e: GameEvent, team: Team, player: string): WireEvent | null {
  const sees = (u: Unit) => world.canSee(team, u);
  switch (e.type) {
    case "shot":
      if (!sees(e.source) && !sees(e.target)) return null;
      return [Ev.Shot, e.source.id, e.target.id, packPosition(e.source.x), packPosition(e.source.y)];
    case "swing":
      return sees(e.source) || sees(e.target) ? [Ev.Swing, e.source.id, e.target.id] : null;
    // Los proyectiles y avisos de zona se envían siempre, porque pueden entrar en tu visión más
    // tarde. El cliente no los dibuja mientras estén en la niebla.
    case "bolt":
      return [
        Ev.Bolt, e.id, e.championId, e.slot, e.source.team, packPosition(e.x), packPosition(e.y),
        Math.round(e.dx * DIRECTION_SCALE), Math.round(e.dy * DIRECTION_SCALE),
      ];
    case "boltEnd":
      return [Ev.BoltEnd, e.id, packPosition(e.x), packPosition(e.y)];
    case "cast":
      if (CHAMPIONS[e.championId]!.abilities[e.slot].type !== "area" && !sees(e.source)) return null;
      return [Ev.Cast, e.source.id, e.championId, e.slot, e.source.team, packPosition(e.x), packPosition(e.y)];
    case "damage":
      return e.player === player ? [Ev.Damage, e.target.id, e.amount] : null;
    case "kill":
      return [Ev.Kill, e.killer?.id ?? 0, e.victim.id];
    case "demolished":
      return [Ev.Demolished, e.unit.id, e.unit.kind, e.unit.team];
    case "death":
      return sees(e.unit) ? [Ev.Death, e.unit.id] : null;
  }
}
