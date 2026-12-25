import { NavGrid, type GameMap } from "@pliegue/sim";
import { Sprite, Texture } from "pixi.js";
import { FOG } from "./palette.ts";

/** Lado de cada cuadro de niebla. Al ampliarse se difumina, así que basta con muy pocos. */
const CELL = 80;
const OPACITY = 0.55;
const UPDATE_MS = 80;

export interface Viewer {
  x: number;
  y: number;
  vision: number;
}

/**
 * Dibuja la niebla. Es solo un efecto visual: quien decide qué se ve es el servidor, que no
 * envía lo que está oculto.
 */
export class Fog {
  readonly sprite: Sprite;
  private readonly cols: number;
  private readonly rows: number;
  private readonly lit: Uint8Array;
  private readonly solid: Uint8Array;
  private readonly alpha: Float32Array;
  private readonly image: ImageData;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly texture: Texture;
  private readonly sight: NavGrid;
  private age = UPDATE_MS;

  constructor(map: GameMap) {
    this.sight = new NavGrid(map, map.walls);
    this.cols = Math.ceil(map.width / CELL);
    this.rows = Math.ceil(map.height / CELL);
    const n = this.cols * this.rows;
    this.lit = new Uint8Array(n);
    this.alpha = new Float32Array(n).fill(1);
    this.solid = new Uint8Array(n);
    for (let i = 0; i < n; i++) this.solid[i] = this.sight.isWalkable(((i % this.cols) + 0.5) * CELL, (Math.floor(i / this.cols) + 0.5) * CELL) ? 0 : 1;

    const canvas = document.createElement("canvas");
    canvas.width = this.cols;
    canvas.height = this.rows;
    this.ctx = canvas.getContext("2d")!;
    this.image = this.ctx.createImageData(this.cols, this.rows);
    for (let i = 0; i < n; i++) this.image.data.set(FOG, i * 4);
    this.texture = Texture.from(canvas);
    this.sprite = new Sprite({ texture: this.texture, scale: CELL });
  }

  isVisible(x: number, y: number): boolean {
    const cx = Math.floor(x / CELL);
    const cy = Math.floor(y / CELL);
    return cx >= 0 && cy >= 0 && cx < this.cols && cy < this.rows && this.lit[cy * this.cols + cx]! > 0;
  }

  /** Recalcula la niebla unas pocas veces por segundo, no en cada fotograma. */
  update(viewers: Iterable<Viewer>, ms: number): void {
    this.age += ms;
    if (this.age < UPDATE_MS) return;
    this.age = 0;

    this.lit.fill(0);
    for (const v of viewers) this.illuminate(v);
    // Los muros no tienen visión propia: se ven si se ve algo a su lado.
    this.spreadToWalls(1);
    this.spreadToWalls(2);

    const { data } = this.image;
    for (let i = 0; i < this.lit.length; i++) {
      const a = (this.alpha[i]! += ((this.lit[i] ? 0 : 1) - this.alpha[i]!) * 0.45);
      data[i * 4 + 3] = a * OPACITY * 255;
    }
    this.ctx.putImageData(this.image, 0, 0);
    this.texture.source.update();
  }

  private illuminate({ x, y, vision }: Viewer): void {
    const x0 = Math.max(0, Math.floor((x - vision) / CELL));
    const x1 = Math.min(this.cols - 1, Math.floor((x + vision) / CELL));
    const y0 = Math.max(0, Math.floor((y - vision) / CELL));
    const y1 = Math.min(this.rows - 1, Math.floor((y + vision) / CELL));
    for (let cy = y0; cy <= y1; cy++) {
      for (let cx = x0; cx <= x1; cx++) {
        const i = cy * this.cols + cx;
        if (this.lit[i] || this.solid[i]) continue;
        const px = (cx + 0.5) * CELL;
        const py = (cy + 0.5) * CELL;
        if ((px - x) ** 2 + (py - y) ** 2 <= vision * vision && this.sight.lineOfSight(x, y, px, py)) this.lit[i] = 1;
      }
    }
  }

  private spreadToWalls(pass: number): void {
    for (let cy = 0; cy < this.rows; cy++) {
      for (let cx = 0; cx < this.cols; cx++) {
        const i = cy * this.cols + cx;
        if (!this.solid[i] || this.lit[i]) continue;
        for (let dy = -1; dy <= 1 && !this.lit[i]; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const nx = cx + dx;
            const ny = cy + dy;
            if (nx < 0 || ny < 0 || nx >= this.cols || ny >= this.rows) continue;
            const near = this.lit[ny * this.cols + nx]!;
            // Las marcas de esta misma pasada (pass + 1) no cuentan, o la luz correría por todo el muro.
            if (near > 0 && near <= pass) {
              this.lit[i] = pass + 1;
              break;
            }
          }
        }
      }
    }
  }
}
