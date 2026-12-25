/** Generador con semilla: los fallos se pueden reproducir. */
export function rng(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

/** Canal en orden (como TCP) con latencia y variación, en tiempo simulado. */
export class Link<T> {
  private queue: { due: number; msg: T }[] = [];
  private last = 0;
  constructor(private latency: number, private jitter: number, private rand: () => number) {}
  send(now: number, msg: T) {
    this.last = Math.max(this.last, now + this.latency + this.rand() * this.jitter);
    this.queue.push({ due: this.last, msg });
  }
  receive(now: number): T[] {
    const n = this.queue.findIndex((m) => m.due > now);
    return this.queue.splice(0, n < 0 ? this.queue.length : n).map((m) => m.msg);
  }
}
