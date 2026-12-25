import { HERO_RADIUS } from "./constants.ts";
import type { GameMap, Rect } from "./map.ts";

/** Lado de una celda de navegación, en unidades de mundo. */
export const CELL = 40;

/** Coste recto y diagonal en enteros: evita diferencias de redondeo entre navegadores. */
const STRAIGHT = 10;
const DIAGONAL = 14;

/**
 * Rejilla de navegación con A* y suavizado por línea de visión.
 *
 * Solo usa sumas, multiplicaciones, divisiones y raíces, que dan el mismo resultado en
 * todos los navegadores. Así cliente y servidor calculan la misma ruta. Los búferes se
 * reservan una vez y se reutilizan para no generar basura en cada clic.
 */
export class NavGrid {
  readonly cols: number;
  readonly rows: number;
  private readonly walkable: Uint8Array;

  private readonly g: Int32Array;
  private readonly parent: Int32Array;
  /** Marca de la búsqueda en la que se tocó cada celda, para no limpiar los búferes. */
  private readonly seen: Uint32Array;
  private readonly closed: Uint32Array;
  private search = 0;

  private heap: Int32Array;
  private heapKey: Int32Array;
  private heapSize = 0;

  constructor(map: GameMap, blocks: readonly Rect[], radius = HERO_RADIUS) {
    this.cols = Math.floor(map.width / CELL);
    this.rows = Math.floor(map.height / CELL);
    const n = this.cols * this.rows;
    this.walkable = new Uint8Array(n);
    this.g = new Int32Array(n);
    this.parent = new Int32Array(n);
    this.seen = new Uint32Array(n);
    this.closed = new Uint32Array(n);
    this.heap = new Int32Array(n * 8);
    this.heapKey = new Int32Array(n * 8);

    // Una celda es transitable si, desde cualquiera de sus puntos, el campeón cabe entero.
    for (let cy = 0; cy < this.rows; cy++) {
      for (let cx = 0; cx < this.cols; cx++) {
        const x0 = cx * CELL;
        const y0 = cy * CELL;
        const x1 = x0 + CELL;
        const y1 = y0 + CELL;
        let ok = x0 >= radius && y0 >= radius && x1 <= map.width - radius && y1 <= map.height - radius;
        for (const w of blocks) {
          if (!ok) break;
          const dx = Math.max(w.x - x1, x0 - (w.x + w.w), 0);
          const dy = Math.max(w.y - y1, y0 - (w.y + w.h), 0);
          if (dx * dx + dy * dy < radius * radius) ok = false;
        }
        this.walkable[cy * this.cols + cx] = ok ? 1 : 0;
      }
    }
  }

  isWalkableCell(cx: number, cy: number): boolean {
    return cx >= 0 && cy >= 0 && cx < this.cols && cy < this.rows && this.walkable[cy * this.cols + cx] === 1;
  }

  isWalkable(x: number, y: number): boolean {
    return this.isWalkableCell(Math.floor(x / CELL), Math.floor(y / CELL));
  }

  /** Punto transitable más cercano al indicado (el propio punto si ya lo es). */
  nearestWalkable(x: number, y: number): { x: number; y: number } {
    if (this.isWalkable(x, y)) return { x, y };
    const cx = Math.min(this.cols - 1, Math.max(0, Math.floor(x / CELL)));
    const cy = Math.min(this.rows - 1, Math.max(0, Math.floor(y / CELL)));
    let best = { x, y };
    let bestD = Infinity;
    const maxRing = Math.max(this.cols, this.rows);
    for (let ring = 0; ring <= maxRing; ring++) {
      // Un anillo más lejano ya no puede contener un punto mejor.
      if (bestD < Infinity && (ring - 1) * CELL > Math.sqrt(bestD)) break;
      for (let j = -ring; j <= ring; j++) {
        const edge = j === -ring || j === ring;
        for (let i = -ring; i <= ring; i += edge ? 1 : Math.max(1, ring * 2)) {
          if (!this.isWalkableCell(cx + i, cy + j)) continue;
          // Punto de la celda más próximo, con un margen para no caer justo en el borde.
          const px = Math.min(Math.max(x, (cx + i) * CELL + 1), (cx + i + 1) * CELL - 1);
          const py = Math.min(Math.max(y, (cy + j) * CELL + 1), (cy + j + 1) * CELL - 1);
          const d = (px - x) * (px - x) + (py - y) * (py - y);
          if (d < bestD) {
            bestD = d;
            best = { x: px, y: py };
          }
        }
      }
    }
    return best;
  }

  /** ¿Se puede ir en línea recta? Recorre todas las celdas que toca el segmento. */
  lineOfSight(x0: number, y0: number, x1: number, y1: number): boolean {
    let cx = Math.floor(x0 / CELL);
    let cy = Math.floor(y0 / CELL);
    const ex = Math.floor(x1 / CELL);
    const ey = Math.floor(y1 / CELL);
    if (!this.isWalkableCell(cx, cy) || !this.isWalkableCell(ex, ey)) return false;

    const dx = x1 - x0;
    const dy = y1 - y0;
    const sx = dx > 0 ? 1 : -1;
    const sy = dy > 0 ? 1 : -1;
    const tdx = dx === 0 ? Infinity : CELL / Math.abs(dx);
    const tdy = dy === 0 ? Infinity : CELL / Math.abs(dy);
    let tx = dx === 0 ? Infinity : ((sx > 0 ? cx + 1 : cx) * CELL - x0) / dx;
    let ty = dy === 0 ? Infinity : ((sy > 0 ? cy + 1 : cy) * CELL - y0) / dy;

    // tx y ty son la fracción del recorrido en que se cruza el siguiente borde. A partir de 1 ya
    // se ha llegado, aunque el destino caiga justo en un borde y la celda no coincida.
    while ((cx !== ex || cy !== ey) && Math.min(tx, ty) < 1) {
      if (Math.abs(tx - ty) < 1e-9) {
        // Pasa por una esquina: exige que las dos celdas contiguas estén libres.
        if (!this.isWalkableCell(cx + sx, cy) || !this.isWalkableCell(cx, cy + sy)) return false;
        cx += sx;
        cy += sy;
        tx += tdx;
        ty += tdy;
      } else if (tx < ty) {
        cx += sx;
        tx += tdx;
      } else {
        cy += sy;
        ty += tdy;
      }
      if (!this.isWalkableCell(cx, cy)) return false;
    }
    return true;
  }

  /**
   * Ruta desde (x0, y0) hasta el punto transitable más cercano a (x1, y1).
   * Devuelve los puntos de paso como [x, y, x, y, ...], sin incluir el origen.
   */
  findPath(x0: number, y0: number, x1: number, y1: number): number[] {
    const goal = this.nearestWalkable(x1, y1);
    if (this.lineOfSight(x0, y0, goal.x, goal.y)) return [goal.x, goal.y];

    const from = this.nearestWalkable(x0, y0);
    const start = this.cellAt(from.x, from.y);
    const end = this.cellAt(goal.x, goal.y);
    const last = this.astar(start, end);

    // Destino inalcanzable: ve al punto más cercano al que sí se puede llegar.
    const reached = last === end;
    const cells: number[] = [];
    for (let c = last; c !== start; c = this.parent[c]!) cells.push(c);
    cells.reverse();

    const pts: number[] = [];
    for (const c of cells) pts.push(this.centerX(c), this.centerY(c));
    if (reached) {
      // La celda final se sustituye por el punto exacto del clic.
      if (pts.length >= 2) pts.length -= 2;
      pts.push(goal.x, goal.y);
    }
    return this.smooth(x0, y0, pts);
  }

  /** Elimina los puntos intermedios que se pueden saltar en línea recta. */
  private smooth(x0: number, y0: number, pts: number[]): number[] {
    const out: number[] = [];
    let ax = x0;
    let ay = y0;
    let i = 0;
    const n = pts.length / 2;
    while (i < n) {
      let far = i;
      for (let k = n - 1; k > i; k--) {
        if (this.lineOfSight(ax, ay, pts[k * 2]!, pts[k * 2 + 1]!)) {
          far = k;
          break;
        }
      }
      ax = pts[far * 2]!;
      ay = pts[far * 2 + 1]!;
      out.push(ax, ay);
      i = far + 1;
    }
    return out;
  }

  private cellAt(x: number, y: number): number {
    return Math.floor(y / CELL) * this.cols + Math.floor(x / CELL);
  }
  private centerX(c: number): number {
    return ((c % this.cols) + 0.5) * CELL;
  }
  private centerY(c: number): number {
    return (Math.floor(c / this.cols) + 0.5) * CELL;
  }

  private heuristic(a: number, b: number): number {
    const dx = Math.abs((a % this.cols) - (b % this.cols));
    const dy = Math.abs(Math.floor(a / this.cols) - Math.floor(b / this.cols));
    return STRAIGHT * Math.max(dx, dy) + (DIAGONAL - STRAIGHT) * Math.min(dx, dy);
  }

  /** Devuelve la celda final, o la más próxima al destino si no hay camino. */
  private astar(start: number, end: number): number {
    const s = ++this.search;
    this.heapSize = 0;
    this.g[start] = 0;
    this.parent[start] = start;
    this.seen[start] = s;
    let closest = start;
    let closestH = this.heuristic(start, end);
    this.push(start, closestH);

    while (this.heapSize > 0) {
      const c = this.pop();
      if (this.closed[c] === s) continue;
      this.closed[c] = s;
      if (c === end) return end;

      const h = this.heuristic(c, end);
      if (h < closestH) {
        closestH = h;
        closest = c;
      }

      const cx = c % this.cols;
      const cy = Math.floor(c / this.cols);
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          if (!this.isWalkableCell(cx + dx, cy + dy)) continue;
          const diagonal = dx !== 0 && dy !== 0;
          // En diagonal no se recortan esquinas.
          if (diagonal && (!this.isWalkableCell(cx + dx, cy) || !this.isWalkableCell(cx, cy + dy))) continue;
          const n = (cy + dy) * this.cols + cx + dx;
          if (this.closed[n] === s) continue;
          const cost = this.g[c]! + (diagonal ? DIAGONAL : STRAIGHT);
          if (this.seen[n] !== s || cost < this.g[n]!) {
            this.seen[n] = s;
            this.g[n] = cost;
            this.parent[n] = c;
            this.push(n, cost + this.heuristic(n, end));
          }
        }
      }
    }
    return closest;
  }

  private push(cell: number, key: number): void {
    let i = this.heapSize++;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.heapKey[p]! <= key) break;
      this.heap[i] = this.heap[p]!;
      this.heapKey[i] = this.heapKey[p]!;
      i = p;
    }
    this.heap[i] = cell;
    this.heapKey[i] = key;
  }

  private pop(): number {
    const top = this.heap[0]!;
    const size = --this.heapSize;
    const cell = this.heap[size]!;
    const key = this.heapKey[size]!;
    let i = 0;
    for (;;) {
      let child = i * 2 + 1;
      if (child >= size) break;
      if (child + 1 < size && this.heapKey[child + 1]! < this.heapKey[child]!) child++;
      if (this.heapKey[child]! >= key) break;
      this.heap[i] = this.heap[child]!;
      this.heapKey[i] = this.heapKey[child]!;
      i = child;
    }
    this.heap[i] = cell;
    this.heapKey[i] = key;
    return top;
  }
}
