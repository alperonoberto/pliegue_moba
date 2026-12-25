import { HERO_RADIUS, Team, type GameMap } from "@pliegue/sim";
import { Application, Container, Sprite, Text } from "pixi.js";
import { DESK, TEAM_COLORS } from "./palette.ts";
import { createGround, createTextures, type Textures } from "./shapes.ts";

/** Alto del mundo visible. Es fijo para que una pantalla mayor no dé ventaja vertical. */
const VIEW_HEIGHT = 1300;
const MARKER_MS = 350;

export interface UnitView {
  sprite: Sprite;
  shadow: Sprite;
  label: Text;
  angle: number;
  lastX: number;
  lastY: number;
}

export class Scene {
  private readonly world = new Container({ isRenderGroup: true });
  private readonly shadows = new Container();
  private readonly bodies = new Container();
  private readonly labels = new Container();
  private readonly marker: Sprite;
  private markerAge = MARKER_MS;
  private scale = 1;

  private constructor(private readonly app: Application, private readonly textures: Textures, private readonly map: GameMap) {
    this.marker = new Sprite({ texture: textures.ring, visible: false });
    this.world.addChild(createGround(map), this.marker, this.shadows, this.bodies, this.labels);
    app.stage.addChild(this.world);
  }

  static async create(parent: HTMLElement, map: GameMap): Promise<Scene> {
    const app = new Application();
    await app.init({
      preference: "webgl",
      powerPreference: "high-performance",
      antialias: true,
      background: DESK,
      resolution: Math.min(window.devicePixelRatio, 2),
      autoDensity: true,
      resizeTo: parent,
      // El bucle lo lleva Game: simulación y dibujo van en el mismo fotograma.
      autoStart: false,
      sharedTicker: false,
      eventMode: "none",
    });
    parent.append(app.canvas);
    return new Scene(app, createTextures(app.renderer), map);
  }

  get canvas(): HTMLCanvasElement {
    return this.app.canvas;
  }

  addUnit(name: string, team: Team, x: number, y: number): UnitView {
    const view: UnitView = {
      shadow: new Sprite({ texture: this.textures.hero[team], tint: 0x000000, alpha: 0.18 }),
      sprite: new Sprite({ texture: this.textures.hero[team] }),
      label: new Text({
        text: name,
        anchor: { x: 0.5, y: 1 },
        style: { fontFamily: "system-ui, sans-serif", fontSize: 26, fontWeight: "600", fill: TEAM_COLORS[team].dark },
      }),
      // Al aparecer, cada equipo mira hacia el rival.
      angle: team === Team.Indigo ? 0 : Math.PI,
      lastX: x,
      lastY: y,
    };
    this.shadows.addChild(view.shadow);
    this.bodies.addChild(view.sprite);
    this.labels.addChild(view.label);
    return view;
  }

  removeUnit(view: UnitView): void {
    view.shadow.destroy();
    view.sprite.destroy();
    view.label.destroy();
  }

  updateUnit(view: UnitView, x: number, y: number, connected: boolean, ms: number): void {
    const dx = x - view.lastX;
    const dy = y - view.lastY;
    view.lastX = x;
    view.lastY = y;
    if (dx * dx + dy * dy > 0.25) {
      // Gira hacia donde avanza, por el lado más corto.
      let diff = Math.atan2(dy, dx) - view.angle;
      diff -= Math.PI * 2 * Math.round(diff / (Math.PI * 2));
      view.angle += diff * (1 - 0.5 ** (ms / 30));
    }
    view.sprite.rotation = view.shadow.rotation = view.angle;
    view.sprite.position.set(x, y);
    view.sprite.alpha = connected ? 1 : 0.4;
    view.shadow.position.set(x + 8, y + 12);
    view.label.position.set(x, y - HERO_RADIUS - 12);
  }

  showMarker(x: number, y: number, team: Team): void {
    this.marker.position.set(x, y);
    this.marker.tint = TEAM_COLORS[team].mid;
    this.markerAge = 0;
  }

  /** Centra la cámara, sin enseñar más que un margen fuera del mapa. */
  follow(x: number, y: number): void {
    const { width, height } = this.app.screen;
    this.scale = height / VIEW_HEIGHT;
    const clamp = (v: number, size: number, view: number) => {
      const margin = 160;
      const half = view / this.scale / 2;
      return half * 2 > size + margin * 2 ? size / 2 : Math.max(half - margin, Math.min(size + margin - half, v));
    };
    const cx = clamp(x, this.map.width, width);
    const cy = clamp(y, this.map.height, height);
    this.world.scale.set(this.scale);
    this.world.position.set(width / 2 - cx * this.scale, height / 2 - cy * this.scale);
  }

  toWorld(screenX: number, screenY: number): { x: number; y: number } {
    return { x: (screenX - this.world.x) / this.scale, y: (screenY - this.world.y) / this.scale };
  }

  render(ms: number): void {
    if (this.markerAge < MARKER_MS) {
      this.markerAge += ms;
      const k = Math.min(1, this.markerAge / MARKER_MS);
      this.marker.visible = k < 1;
      this.marker.scale.set(1.1 - k * 0.8);
      this.marker.alpha = 1 - k;
    }
    this.app.render();
  }

  destroy(): void {
    this.app.destroy({ removeView: true }, { children: true, texture: true });
  }
}
