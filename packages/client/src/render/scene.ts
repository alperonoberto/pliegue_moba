import type { UnitState } from "@pliegue/protocol";
import type { GameMap } from "@pliegue/sim";
import { Application, Container, Sprite } from "pixi.js";
import { Effects } from "./effects.ts";
import { Fog, type Viewer } from "./fog.ts";
import { DESK } from "./palette.ts";
import { createGround, createTextures, type Textures } from "./shapes.ts";
import { UnitView, type Layers } from "./unitView.ts";

/** Alto del mundo visible. Es fijo para que una pantalla mayor no dé ventaja vertical. */
const VIEW_HEIGHT = 1300;

export class Scene {
  readonly effects: Effects;
  readonly fog: Fog;
  private readonly textures: Textures;
  private readonly world = new Container({ isRenderGroup: true });
  private readonly layers: Layers = {
    ground: new Container(),
    bodies: new Container(),
    heroes: new Container(),
    bars: new Container(),
    labels: new Container(),
  };
  private readonly highlight: Sprite;
  private scale = 1;

  private constructor(private readonly app: Application, private readonly map: GameMap) {
    this.textures = createTextures(app.renderer);
    this.fog = new Fog(map);
    this.effects = new Effects(this.textures, (x, y) => this.fog.isVisible(x, y));
    this.highlight = new Sprite({ texture: this.textures.ring, visible: false, tint: 0x9e2c1b });
    const { ground, bodies, heroes, bars, labels } = this.layers;
    this.world.addChild(createGround(map), this.fog.sprite, this.effects.below, ground, this.highlight, bodies, heroes, this.effects.above, bars, labels);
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
    return new Scene(app, map);
  }

  get canvas(): HTMLCanvasElement {
    return this.app.canvas;
  }

  addUnit(state: UnitState, name: string | undefined, mine: boolean): UnitView {
    return new UnitView(this.layers, this.textures, state, name, mine);
  }

  /** Rodea al enemigo que hay bajo el cursor. */
  setHighlight(view: UnitView | null): void {
    this.highlight.visible = view !== null;
    if (!view) return;
    this.highlight.position.set(view.x, view.y);
    this.highlight.scale.set((view.radius + 14) / 100);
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

  render(viewers: Iterable<Viewer>, ms: number): void {
    this.fog.update(viewers, ms);
    this.effects.update(ms);
    this.app.render();
  }

  destroy(): void {
    this.app.destroy({ removeView: true }, { children: true, texture: true });
  }
}
