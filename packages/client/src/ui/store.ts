import { Phase } from "@pliegue/protocol";
import { Difficulty, type Team } from "@pliegue/sim";
import { signal } from "@preact/signals";

export type Status = "menu" | "conectando" | "cambiando" | "jugando" | "reconectando" | "error";

export interface RosterEntry {
  id: string;
  name: string;
  team: Team;
  champion: number;
  kills: number;
  deaths: number;
  connected: boolean;
  bot: boolean;
  me: boolean;
}

export const status = signal<Status>("menu");
export const errorText = signal("");
export const stats = signal({ fps: 0, frameMs: 0, ping: 0, delay: 0, corrections: 0, lastCorrection: 0 });

/** Partida. Se actualiza unas pocas veces por segundo, no en cada fotograma. */
export const phase = signal<Phase>(Phase.Waiting);
export const winner = signal<Team>(0);
export const clock = signal(0);
/** Nivel de los bots. */
export const level = signal<Difficulty>(Difficulty.Normal);
export const roster = signal<RosterEntry[]>([]);
export const hero = signal({ hp: 0, maxHp: 1, shield: 0, respawn: 0 });
/** Segundos que faltan para cada habilidad. */
export const cooldowns = signal<readonly number[]>([0, 0, 0, 0]);

export const feed = signal<{ id: number; text: string; team: Team }[]>([]);
let nextFeed = 0;
export function announce(text: string, team: Team): void {
  const id = nextFeed++;
  feed.value = [...feed.value.slice(-4), { id, text, team }];
  setTimeout(() => (feed.value = feed.value.filter((f) => f.id !== id)), 6000);
}
