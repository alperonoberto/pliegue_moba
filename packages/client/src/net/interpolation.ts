import { DT_MS } from "@pliegue/sim";

/** Ventana con la que se mide la irregularidad de la red, en paquetes (unos 3 s). */
const WINDOW = 90;
const MIN_DELAY = DT_MS * 1.5;
const MAX_DELAY = 250;

/**
 * Decide en qué momento de la partida se dibuja a los demás.
 *
 * Los demás se dibujan un poco en el pasado para tener siempre dos posiciones entre las que
 * interpolar. Ese retraso se adapta: mínimo en una red estable y mayor si los paquetes llegan
 * irregulares.
 */
export class RenderClock {
  /** Hora local de llegada menos hora de partida de cada paquete reciente. */
  private readonly offsets: number[] = [];
  private best = 0;
  private renderMs = Number.NaN;
  delay = MIN_DELAY;

  onSnapshot(tick: number, now: number): void {
    this.offsets.push(now - tick * DT_MS);
    if (this.offsets.length > WINDOW) this.offsets.shift();
    const sorted = [...this.offsets].sort((a, b) => a - b);
    this.best = sorted[0]!;
    const jitter = sorted[Math.floor((sorted.length - 1) * 0.95)]! - this.best;
    this.delay = Math.min(MAX_DELAY, MIN_DELAY + jitter);
  }

  /** Avanza el reloj y devuelve el tick (con decimales) que toca dibujar. */
  advance(now: number, frameMs: number): number {
    const target = now - this.best - this.delay;
    const drift = target - (this.renderMs + frameMs);
    if (!(Math.abs(drift) < 300)) this.renderMs = target;
    // Se corrige acelerando o frenando un 10 % como mucho: no se aprecia a simple vista.
    else this.renderMs += frameMs + Math.max(-0.1 * frameMs, Math.min(0.1 * frameMs, drift));
    return this.renderMs / DT_MS;
  }
}

const SAMPLES = 32;

/** Últimas posiciones conocidas de una unidad ajena. */
export class Track {
  private readonly ticks = new Float64Array(SAMPLES).fill(-1);
  private readonly xs = new Float64Array(SAMPLES);
  private readonly ys = new Float64Array(SAMPLES);
  private head = -1;
  private count = 0;

  push(tick: number, x: number, y: number): void {
    this.head = (this.head + 1) % SAMPLES;
    this.ticks[this.head] = tick;
    this.xs[this.head] = x;
    this.ys[this.head] = y;
    if (this.count < SAMPLES) this.count++;
  }

  sample(tick: number, out: { x: number; y: number }): void {
    if (this.count === 0) return;
    let newer = this.head;
    // Sin datos más recientes, se espera en la última posición: extrapolar provoca rebotes al girar.
    if (tick >= this.ticks[newer]!) {
      out.x = this.xs[newer]!;
      out.y = this.ys[newer]!;
      return;
    }
    for (let i = 1; i < this.count; i++) {
      const older = (this.head - i + SAMPLES) % SAMPLES;
      const t0 = this.ticks[older]!;
      if (t0 <= tick) {
        const k = (tick - t0) / (this.ticks[newer]! - t0);
        out.x = this.xs[older]! + (this.xs[newer]! - this.xs[older]!) * k;
        out.y = this.ys[older]! + (this.ys[newer]! - this.ys[older]!) * k;
        return;
      }
      newer = older;
    }
    out.x = this.xs[newer]!;
    out.y = this.ys[newer]!;
  }
}
