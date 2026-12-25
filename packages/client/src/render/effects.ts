import { CHAMPIONS, DARDO, type Point, type Slot, Team } from "@pliegue/sim";
import { BitmapText, Container, Sprite, type Texture } from "pixi.js";
import { INK, TEAM_COLORS } from "./palette.ts";
import type { Textures } from "./shapes.ts";
import type { UnitView } from "./unitView.ts";

interface Shot {
  sprite: Sprite;
  target: UnitView;
  speed: number;
}

interface Bolt {
  sprite: Sprite;
  x: number;
  y: number;
  dx: number;
  dy: number;
  speed: number;
  left: number;
  enemy: boolean;
}

/** Animación corta que se consume sola. `frame` recibe el progreso de 0 a 1. */
interface Tween {
  age: number;
  life: number;
  frame: (k: number) => void;
  done: () => void;
}

/** Proyectiles, avisos, números de daño y caídas. Los sprites se reciclan. */
export class Effects {
  /** Bajo las unidades: avisos de zona y ondas. */
  readonly below = new Container();
  /** Sobre las unidades: proyectiles y números. */
  readonly above = new Container();

  private readonly shots: Shot[] = [];
  private readonly bolts = new Map<number, Bolt>();
  private readonly tweens: Tween[] = [];
  private readonly pool: Sprite[] = [];
  private readonly texts: BitmapText[] = [];

  constructor(private readonly textures: Textures, private readonly isVisible: (x: number, y: number) => boolean) {}

  shot(from: Point, target: UnitView, team: Team, speed: number, big: boolean): void {
    const sprite = this.take(this.above, this.textures.drop, TEAM_COLORS[team].dark);
    sprite.scale.set(big ? 1.5 : 0.8);
    sprite.position.set(from.x, from.y);
    this.shots.push({ sprite, target, speed });
  }

  bolt(id: number, championId: number, slot: Slot, team: Team, x: number, y: number, dx: number, dy: number, enemy: boolean): void {
    const ability = CHAMPIONS[championId]!.abilities[slot];
    if (ability.type !== "projectile") return;
    const sprite = this.take(this.above, this.textures.plane, TEAM_COLORS[team].mid);
    sprite.scale.set(ability.width / 80);
    sprite.rotation = Math.atan2(dy, dx);
    sprite.position.set(x, y);
    this.bolts.set(id, { sprite, x, y, dx, dy, speed: ability.speed, left: ability.range, enemy });
  }

  boltEnd(id: number, x: number, y: number): void {
    const bolt = this.bolts.get(id);
    if (!bolt) return;
    if (bolt.sprite.visible) this.ripple(x, y, 60, bolt.sprite.tint);
    this.give(bolt.sprite);
    this.bolts.delete(id);
  }

  cast(championId: number, slot: Slot, team: Team, x: number, y: number, enemy: boolean): void {
    const ability = CHAMPIONS[championId]!.abilities[slot];
    const color = TEAM_COLORS[team].mid;
    if (ability.type !== "area") {
      this.ripple(x, y, championId === DARDO ? 90 : 110, color);
      return;
    }
    if (enemy && !this.isVisible(x, y)) return;
    // El aviso se llena hasta que cae el golpe.
    const scale = ability.radius / 100;
    const ring = this.take(this.below, this.textures.ring, TEAM_COLORS[team].dark);
    const disc = this.take(this.below, this.textures.disc, color);
    ring.position.set(x, y);
    disc.position.set(x, y);
    ring.scale.set(scale);
    this.tween(
      ability.delay * 1000,
      (k) => {
        disc.scale.set(scale * k);
        disc.alpha = 0.15 + 0.3 * k;
      },
      () => {
        this.give(ring);
        this.give(disc);
        this.ripple(x, y, ability.radius * 1.1, color);
      },
    );
  }

  ripple(x: number, y: number, radius: number, color: number): void {
    const ring = this.take(this.below, this.textures.ring, color);
    ring.position.set(x, y);
    this.tween(
      280,
      (k) => {
        ring.scale.set((radius / 100) * (0.4 + 0.6 * k));
        ring.alpha = 1 - k;
      },
      () => this.give(ring),
    );
  }

  marker(x: number, y: number, color: number): void {
    const ring = this.take(this.below, this.textures.ring, color);
    ring.position.set(x, y);
    this.tween(
      350,
      (k) => {
        ring.scale.set(0.45 - 0.35 * k);
        ring.alpha = 1 - k;
      },
      () => this.give(ring),
    );
  }

  damage(x: number, y: number, amount: number): void {
    const text = this.texts.pop() ?? new BitmapText({ text: "", anchor: 0.5, style: { fontFamily: "sans-serif", fontSize: 30, fontWeight: "700", fill: INK } });
    text.text = String(amount);
    text.visible = true;
    this.above.addChild(text);
    const drift = (Math.random() - 0.5) * 50;
    this.tween(
      650,
      (k) => {
        text.position.set(x + drift * k, y - 40 - 60 * k);
        text.alpha = k < 0.6 ? 1 : (1 - k) / 0.4;
      },
      () => {
        text.visible = false;
        this.texts.push(text);
      },
    );
  }

  /** Quien cae se arruga hasta quedar en una bola de papel. */
  crumple(sprite: Sprite): void {
    sprite.tint = 0xd8d0c0;
    const { rotation } = sprite;
    const { x: sx, y: sy } = sprite.scale;
    this.tween(
      420,
      (k) => {
        sprite.rotation = rotation + k * 2.5;
        sprite.scale.set(sx * (1 - 0.75 * k), sy * (1 - 0.6 * k));
        sprite.alpha = 1 - k * k;
      },
      () => sprite.destroy(),
    );
  }

  update(ms: number): void {
    const s = ms / 1000;
    for (let i = this.shots.length - 1; i >= 0; i--) {
      const { sprite, target, speed } = this.shots[i]!;
      const dx = target.x - sprite.x;
      const dy = target.y - sprite.y;
      const d = Math.hypot(dx, dy);
      const step = speed * s;
      if (d <= step + target.radius * 0.6) {
        this.give(sprite);
        this.shots[i] = this.shots.at(-1)!;
        this.shots.pop();
        continue;
      }
      sprite.x += (dx / d) * step;
      sprite.y += (dy / d) * step;
    }
    for (const [id, b] of this.bolts) {
      const step = Math.min(b.left, b.speed * s);
      b.x += b.dx * step;
      b.y += b.dy * step;
      b.left -= step;
      b.sprite.position.set(b.x, b.y);
      b.sprite.visible = !b.enemy || this.isVisible(b.x, b.y);
      if (b.left <= 0) {
        this.give(b.sprite);
        this.bolts.delete(id);
      }
    }
    for (let i = this.tweens.length - 1; i >= 0; i--) {
      const t = this.tweens[i]!;
      t.age += ms;
      if (t.age < t.life) {
        t.frame(t.age / t.life);
        continue;
      }
      this.tweens[i] = this.tweens.at(-1)!;
      this.tweens.pop();
      t.done();
    }
  }

  /** Borra lo que esté en vuelo, al empezar otra partida. */
  clear(): void {
    for (const s of this.shots) this.give(s.sprite);
    for (const b of this.bolts.values()) this.give(b.sprite);
    this.shots.length = 0;
    this.bolts.clear();
  }

  private tween(life: number, frame: (k: number) => void, done: () => void): void {
    frame(0);
    this.tweens.push({ age: 0, life, frame, done });
  }

  private take(layer: Container, texture: Texture, tint: number): Sprite {
    const sprite = this.pool.pop() ?? new Sprite();
    sprite.texture = texture;
    sprite.anchor.copyFrom(texture.defaultAnchor!);
    sprite.tint = tint;
    sprite.alpha = 1;
    sprite.rotation = 0;
    sprite.scale.set(1);
    sprite.visible = true;
    layer.addChild(sprite);
    return sprite;
  }

  private give(sprite: Sprite): void {
    sprite.visible = false;
    sprite.removeFromParent();
    this.pool.push(sprite);
  }
}
