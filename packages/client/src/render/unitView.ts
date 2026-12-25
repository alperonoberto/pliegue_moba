import { Flag, type UnitState } from "@pliegue/protocol";
import { CHAMPIONS, isStructure, Kind, statsOf, Team } from "@pliegue/sim";
import { Sprite, Text, Texture, type Container } from "pixi.js";
import { INK, TEAM_COLORS } from "./palette.ts";
import type { Textures } from "./shapes.ts";

export interface Layers {
  ground: Container;
  bodies: Container;
  heroes: Container;
  bars: Container;
  labels: Container;
}

const BAR = {
  hero: { width: 110, height: 13 },
  minion: { width: 52, height: 6 },
  structure: { width: 150, height: 12 },
};

/** Todo lo que se dibuja de una unidad. */
export class UnitView {
  x: number;
  y: number;
  readonly radius: number;
  private readonly sprite: Sprite;
  private readonly base?: Sprite;
  private readonly label?: Text;
  private readonly barBack: Sprite;
  private readonly barFill: Sprite;
  private readonly barShield: Sprite;
  private readonly bar: { width: number; height: number };
  private angle: number;
  private wanted: number;
  /** Empujón hacia delante al golpear, de 1 a 0. */
  private lunge = 0;

  constructor(layers: Layers, textures: Textures, readonly state: UnitState, name: string | undefined, mine: boolean) {
    const team = state.team as Team;
    const kind = state.kind as Kind;
    this.x = this.y = 0;
    this.angle = this.wanted = team === Team.Indigo ? 0 : Math.PI;

    if (kind === Kind.Hero) {
      this.radius = CHAMPIONS[state.champion]!.stats.radius;
      this.sprite = new Sprite(textures.heroes[state.champion]![team]);
      this.base = new Sprite(textures.base[team]);
      layers.ground.addChild(this.base);
      this.bar = BAR.hero;
      this.label = new Text({
        text: name ?? "",
        anchor: { x: 0.5, y: 1 },
        style: { fontFamily: "system-ui, sans-serif", fontSize: 24, fontWeight: mine ? "800" : "600", fill: TEAM_COLORS[team].dark },
      });
      layers.labels.addChild(this.label);
    } else {
      this.radius = statsOf(kind).radius;
      this.sprite = new Sprite(textures.units[kind][team]);
      this.bar = isStructure(kind) ? BAR.structure : BAR.minion;
      if (isStructure(kind)) this.angle = this.wanted = 0;
    }
    (kind === Kind.Hero ? layers.heroes : layers.bodies).addChild(this.sprite);

    const { width, height } = this.bar;
    this.barBack = new Sprite({ texture: Texture.WHITE, tint: INK, width: width + 4, height: height + 4 });
    this.barFill = new Sprite({ texture: Texture.WHITE, tint: TEAM_COLORS[team].mid, height });
    this.barShield = new Sprite({ texture: Texture.WHITE, tint: 0xffffff, height });
    layers.bars.addChild(this.barBack, this.barFill, this.barShield);
  }

  /** Mira hacia un punto mientras no se mueva. */
  aim(x: number, y: number): void {
    if (isStructure(this.state.kind as Kind)) return;
    this.wanted = Math.atan2(y - this.y, x - this.x);
  }

  strike(x: number, y: number): void {
    this.aim(x, y);
    this.lunge = 1;
  }

  place(x: number, y: number): void {
    this.x = x;
    this.y = y;
  }

  update(x: number, y: number, connected: boolean, ms: number): void {
    const { state } = this;
    const dx = x - this.x;
    const dy = y - this.y;
    this.x = x;
    this.y = y;
    if (dx * dx + dy * dy > 0.25) this.wanted = Math.atan2(dy, dx);
    // Gira por el lado más corto.
    let diff = this.wanted - this.angle;
    diff -= Math.PI * 2 * Math.round(diff / (Math.PI * 2));
    this.angle += diff * (1 - 0.5 ** (ms / 30));

    this.lunge = Math.max(0, this.lunge - ms / 160);
    const push = this.lunge * this.radius * 0.5;
    this.sprite.rotation = this.angle;
    this.sprite.position.set(x + Math.cos(this.angle) * push, y + Math.sin(this.angle) * push);
    this.sprite.alpha = connected ? 1 : 0.4;
    // Clavado al suelo se ve gris; ralentizado, apagado.
    this.sprite.tint = state.flags & Flag.Rooted ? 0x9a9a9a : state.flags & Flag.Slowed ? 0xcfcfcf : 0xffffff;
    this.base?.position.set(x, y);

    const { width, height } = this.bar;
    const left = x - width / 2;
    const top = y - this.radius - height - (this.base ? 22 : 12);
    // Con la vida completa, súbditos y estructuras protegidas no necesitan barra.
    const shown = this.base !== undefined || state.hp < state.maxHp;
    this.barBack.visible = this.barFill.visible = shown;
    this.barShield.visible = shown && state.shield > 0;
    if (shown) {
      const total = Math.max(state.maxHp, state.hp + state.shield);
      this.barBack.position.set(left - 2, top - 2);
      this.barFill.position.set(left, top);
      this.barFill.width = (width * state.hp) / total;
      if (state.shield > 0) {
        this.barShield.position.set(left + this.barFill.width, top);
        this.barShield.width = (width * state.shield) / total;
      }
    }
    this.label?.position.set(x, top - 4);
  }

  /** Quita la unidad del mapa y devuelve su figura, por si se quiere animar su caída. */
  destroy(keepSprite: boolean): Sprite | null {
    this.base?.destroy();
    this.label?.destroy();
    this.barBack.destroy();
    this.barFill.destroy();
    this.barShield.destroy();
    if (keepSprite) return this.sprite;
    this.sprite.destroy();
    return null;
  }
}
