/**
 * Simula una conexión lenta delante del servidor del juego.
 *
 * Retrasa los bytes en los dos sentidos sin desordenarlos, igual que TCP: si un trozo se
 * retrasa, los siguientes esperan detrás. Uso:
 *
 *   node tools/lagproxy.ts --rtt 100 --jitter 20 --port 2568 --target 2567
 */
import net from "node:net";
import { parseArgs } from "node:util";

export interface LagOptions {
  port: number;
  target: number;
  /** Latencia de ida y vuelta, en ms. */
  rtt: number;
  /** Variación máxima añadida a cada trozo, en ms. */
  jitter: number;
}

export function startLagProxy({ port, target, rtt, jitter }: LagOptions): net.Server {
  const pipe = (from: net.Socket, to: net.Socket) => {
    let lastDue = 0;
    // Cada temporizador ejecuta lo primero de la cola: aunque dos venzan casi a la vez, el orden se mantiene.
    const queue: (() => void)[] = [];
    const later = (fn: () => void) => {
      const now = performance.now();
      lastDue = Math.max(lastDue, now + rtt / 2 + Math.random() * jitter);
      queue.push(fn);
      setTimeout(() => queue.shift()!(), lastDue - now);
    };
    from.on("data", (chunk) => later(() => to.writable && to.write(chunk)));
    from.on("end", () => later(() => to.end()));
    from.on("error", () => to.destroy());
    from.on("close", () => later(() => to.destroy()));
  };
  return net
    .createServer((client) => {
      const server = net.connect(target, "127.0.0.1");
      client.setNoDelay(true);
      server.setNoDelay(true);
      pipe(client, server);
      pipe(server, client);
    })
    .listen(port);
}

if (import.meta.main) {
  const { values } = parseArgs({
    options: {
      rtt: { type: "string", default: "100" },
      jitter: { type: "string", default: "20" },
      port: { type: "string", default: "2568" },
      target: { type: "string", default: "2567" },
    },
  });
  const opts = {
    rtt: Number(values.rtt),
    jitter: Number(values.jitter),
    port: Number(values.port),
    target: Number(values.target),
  };
  startLagProxy(opts);
  console.log(`Red lenta en http://localhost:${opts.port} (${opts.rtt} ms de ida y vuelta y hasta ${opts.jitter} ms de variación por sentido)`);
}
