import { signal } from "@preact/signals";

export type Status = "menu" | "conectando" | "jugando" | "reconectando" | "error";

export const status = signal<Status>("menu");
export const errorText = signal("");
export const players = signal(0);
export const stats = signal({ fps: 0, frameMs: 0, ping: 0, delay: 0, corrections: 0, lastCorrection: 0 });
