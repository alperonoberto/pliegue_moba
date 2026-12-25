import { performance } from "node:perf_hooks";

/** Si el proceso se atasca más que esto, se descarta el retraso en vez de recuperarlo de golpe. */
const MAX_CATCH_UP = 5;

/**
 * Llama a `step` a un ritmo fijo, corrigiendo la deriva de los temporizadores.
 *
 * `setInterval(33)` no cuadra con pasos de 33,33 ms: cada pocos segundos se saltaría uno y
 * los demás jugadores darían un tirón. Aquí cada espera se calcula contra el reloj real.
 */
export function startFixedLoop(step: () => void, rate: number): () => void {
  const interval = 1000 / rate;
  let next = performance.now() + interval;
  let timer: NodeJS.Timeout;
  let stopped = false;

  const fire = () => {
    const now = performance.now();
    if (now - next > interval * MAX_CATCH_UP) next = now;
    while (!stopped && next <= now) {
      step();
      next += interval;
    }
    if (!stopped) timer = setTimeout(fire, Math.max(0, next - performance.now()));
  };

  timer = setTimeout(fire, interval);
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}
