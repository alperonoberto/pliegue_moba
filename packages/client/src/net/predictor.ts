import { chase, createBody, DT, moveTo, stepBody, startDash, stop, type Body, type NavGrid, type Point } from "@pliegue/sim";

/** Órdenes que mueven al jugador local y que se predicen. */
export type Order =
  | { readonly type: "move"; readonly x: number; readonly y: number }
  | { readonly type: "stop" }
  /** `reach` es la distancia a la que se deja de perseguir. */
  | { readonly type: "attack"; readonly target: number; readonly reach: number }
  | { readonly type: "dash"; readonly x: number; readonly y: number; readonly distance: number };

/** Lo que el servidor dice del jugador local. */
export interface Truth extends Point {
  readonly ackSeq: number;
  /** Pasos simulados desde que aplicó esa orden. */
  readonly steps: number;
  readonly speed: number;
  readonly dash: Point | null;
}

interface Pending {
  seq: number;
  /** Tick local en el que estaba la predicción al dar la orden. */
  tick: number;
  order: Order;
}

const STOP: Order = { type: "stop" };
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
  /** La primera es la última confirmada; las demás van de camino. */
  private orders: Pending[];
  private current: Order = STOP;
  private readonly histX = new Float64Array(HISTORY);
  private readonly histY = new Float64Array(HISTORY);
  private prevX: number;
  private prevY: number;
  private errX = 0;
  private errY = 0;

  /** Correcciones hechas y tamaño de la última, para el panel de diagnóstico y las pruebas. */
  corrections = 0;
  lastCorrection = 0;

  constructor(
    private readonly nav: NavGrid,
    start: Truth,
    /** Última posición conocida de una unidad, o undefined si ya no se ve. */
    private readonly locate: (unit: number) => Point | undefined,
  ) {
    this.body = createBody(start.x, start.y, start.speed);
    this.prevX = start.x;
    this.prevY = start.y;
    this.orders = [{ seq: start.ackSeq, tick: -start.steps, order: STOP }];
    this.record();
  }

  /** Aplica una orden al instante. `seq` es el número con el que se envía. */
  order(seq: number, order: Order): void {
    this.orders.push({ seq, tick: this.tick, order });
    this.apply(order);
  }

  step(): void {
    this.prevX = this.body.x;
    this.prevY = this.body.y;
    this.advance();
  }

  reconcile(truth: Truth): void {
    this.body.speed = truth.speed;
    const i = this.orders.findIndex((o) => o.seq === truth.ackSeq);
    if (i < 0) {
      // Orden que no dimos nosotros (de antes de reaparecer): se parte de lo que diga el servidor.
      if (truth.ackSeq > this.orders.at(-1)!.seq) this.orders = [{ seq: truth.ackSeq, tick: this.tick - truth.steps, order: STOP }];
      return;
    }
    if (i > 0) this.orders.splice(0, i);
    const acked = this.orders[0]!;

    let at = acked.tick + truth.steps;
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

    if (at >= 0 && this.tick - at < HISTORY) {
      const dx = this.histX[at % HISTORY]! - truth.x;
      const dy = this.histY[at % HISTORY]! - truth.y;
      if (dx * dx + dy * dy <= TOLERANCE * TOLERANCE) return;
    } else {
      at = this.tick;
    }
    this.replay(at, truth);
  }

  private replay(from: number, truth: Truth): void {
    const b = this.body;
    const oldX = b.x;
    const oldY = b.y;
    const now = this.tick;

    b.x = truth.x;
    b.y = truth.y;
    b.dash = truth.dash;
    // El salto ya confirmado viene en `truth.dash`; repetirlo lo haría saltar dos veces.
    const acked = this.orders[0]!.order;
    this.apply(acked.type === "dash" ? STOP : acked);
    this.tick = from;
    this.record();
    let next = 1;
    for (;;) {
      while (next < this.orders.length && this.orders[next]!.tick <= this.tick) this.apply(this.orders[next++]!.order);
      if (this.tick === now) break;
      this.advance();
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

  private apply(order: Order): void {
    this.current = order;
    if (order.type === "move") moveTo(this.body, this.nav, order.x, order.y);
    else if (order.type === "dash") startDash(this.body, this.nav, order.x, order.y, order.distance);
    else if (order.type === "stop") stop(this.body);
  }

  private advance(): void {
    if (this.current.type === "attack") {
      const t = this.locate(this.current.target);
      if (t) chase(this.body, this.nav, t.x, t.y, this.current.reach);
      else stop(this.body);
    }
    stepBody(this.body, DT);
    this.tick++;
    this.record();
  }

  private record(): void {
    const i = this.tick % HISTORY;
    this.histX[i] = this.body.x;
    this.histY[i] = this.body.y;
  }
}
