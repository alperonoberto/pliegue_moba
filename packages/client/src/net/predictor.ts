import { createBody, DT, moveTo, NavGrid, stepBody, stop, type Body } from "@pliegue/sim";

interface Order {
  seq: number;
  /** Tick local en el que estaba la predicción al dar la orden. */
  tick: number;
  target: { x: number; y: number } | null;
}

const HISTORY = 256;
/** Diferencia tolerada con el servidor. Cubre de sobra el redondeo de las posiciones enviadas. */
const TOLERANCE = 0.5;
/** Las correcciones se disimulan reduciéndolas a la mitad cada tantos ms... */
const CORRECTION_HALF_LIFE = 60;
/** ...salvo que sean tan grandes que deslizarse quedaría peor que saltar. */
const TELEPORT = 400;

/**
 * Mueve al jugador local al instante, sin esperar al servidor.
 *
 * El servidor confirma cada orden con su número y el tick en que la aplicó. Con eso sabemos
 * qué posición habíamos predicho para ese mismo momento. Si coincide, no hay nada que hacer;
 * si no, volvemos a la posición del servidor y repetimos los pasos dados desde entonces.
 *
 * Solo se envían las órdenes, no una entrada por tick: estar quieto no gasta red.
 */
export class Predictor {
  private readonly body: Body;
  private tick = 0;
  private seq = 0;
  private orders: Order[];
  private readonly histX = new Float64Array(HISTORY);
  private readonly histY = new Float64Array(HISTORY);
  private prevX: number;
  private prevY: number;
  private errX = 0;
  private errY = 0;

  /** Correcciones hechas y tamaño de la última, para el panel de diagnóstico y las pruebas. */
  corrections = 0;
  lastCorrection = 0;

  constructor(private readonly nav: NavGrid, x: number, y: number, speed: number) {
    this.body = createBody(x, y, speed);
    this.prevX = x;
    this.prevY = y;
    this.orders = [{ seq: 0, tick: 0, target: null }];
    this.record();
  }

  /** Aplica una orden al instante y devuelve el número con el que hay que enviarla. */
  order(target: { x: number; y: number } | null): number {
    const order: Order = { seq: ++this.seq, tick: this.tick, target };
    this.orders.push(order);
    this.apply(order);
    return order.seq;
  }

  step(): void {
    this.prevX = this.body.x;
    this.prevY = this.body.y;
    stepBody(this.body, DT);
    this.tick++;
    this.record();
  }

  /**
   * Compara con el servidor.
   * @param ackSeq última orden que ha aplicado
   * @param steps pasos simulados desde que la aplicó
   */
  reconcile(ackSeq: number, steps: number, x: number, y: number): void {
    const i = this.orders.findIndex((o) => o.seq === ackSeq);
    if (i < 0) return;
    if (i > 0) this.orders.splice(0, i);
    const acked = this.orders[0]!;

    let at = acked.tick + steps;
    // El servidor sigue con la orden anterior porque la nueva aún va de camino. Nosotros ya hemos
    // cambiado de rumbo, así que no hay nada comparable hasta que la confirme.
    const next = this.orders[1];
    if (next && at > next.tick) return;

    if (at > this.tick) {
      // Vamos por detrás del servidor (por ejemplo, la pestaña estuvo oculta): nos ponemos al día.
      const behind = at - this.tick;
      for (const o of this.orders) o.tick -= behind;
      at = this.tick;
    }

    const known = this.tick - at < HISTORY;
    if (known) {
      const dx = this.histX[at % HISTORY]! - x;
      const dy = this.histY[at % HISTORY]! - y;
      if (dx * dx + dy * dy <= TOLERANCE * TOLERANCE) return;
    } else {
      at = this.tick;
    }
    this.replay(at, x, y);
  }

  private replay(from: number, x: number, y: number): void {
    const b = this.body;
    const oldX = b.x;
    const oldY = b.y;
    const now = this.tick;

    b.x = x;
    b.y = y;
    this.apply(this.orders[0]!);
    this.tick = from;
    let next = 1;
    for (;;) {
      while (next < this.orders.length && this.orders[next]!.tick <= this.tick) this.apply(this.orders[next++]!);
      this.record();
      if (this.tick === now) break;
      stepBody(b, DT);
      this.tick++;
    }

    const cx = oldX - b.x;
    const cy = oldY - b.y;
    // Desplaza también el punto anterior para que la interpolación entre pasos siga siendo continua.
    this.prevX -= cx;
    this.prevY -= cy;
    this.errX += cx;
    this.errY += cy;
    if (this.errX * this.errX + this.errY * this.errY > TELEPORT * TELEPORT) this.errX = this.errY = 0;
    this.corrections++;
    this.lastCorrection = Math.sqrt(cx * cx + cy * cy);
  }

  /** Reduce el error visible. Llamar una vez por fotograma. */
  smooth(ms: number): void {
    const k = 0.5 ** (ms / CORRECTION_HALF_LIFE);
    this.errX *= k;
    this.errY *= k;
  }

  /** Posición que hay que dibujar, con `alpha` entre el paso anterior (0) y el actual (1). */
  sample(alpha: number, out: { x: number; y: number }): void {
    out.x = this.prevX + (this.body.x - this.prevX) * alpha + this.errX;
    out.y = this.prevY + (this.body.y - this.prevY) * alpha + this.errY;
  }

  /** Destino final de la orden en curso, si aún no ha llegado. */
  get destination(): { x: number; y: number } | null {
    const { path, leg } = this.body;
    return leg < path.length ? { x: path[path.length - 2]!, y: path[path.length - 1]! } : null;
  }

  private apply(o: Order): void {
    if (o.target) moveTo(this.body, this.nav, o.target.x, o.target.y);
    else stop(this.body);
  }

  private record(): void {
    this.histX[this.tick % HISTORY] = this.body.x;
    this.histY[this.tick % HISTORY] = this.body.y;
  }
}
