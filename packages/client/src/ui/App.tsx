import { MAX_NAME_LENGTH, Phase, TEAM_SIZE } from "@pliegue/protocol";
import { CHAMPIONS, Difficulty, SLOTS, Team } from "@pliegue/sim";
import { useSignal } from "@preact/signals";
import { MINIMAP_SIZE } from "../render/minimap.ts";
import { clock, cooldowns, errorText, feed, hero, level, phase, roster, stats, status, winner, type RosterEntry } from "./store.ts";

const NAME_KEY = "pliegue.nombre";
const TEAM_NAMES = { [Team.Indigo]: "Índigo", [Team.Bermellon]: "Bermellón" };
const teamClass = (t: Team) => (t === Team.Indigo ? "indigo" : "bermellon");

/** Puede fallar si el navegador bloquea el almacenamiento; el nombre no es imprescindible. */
function loadName(): string {
  try {
    return localStorage.getItem(NAME_KEY) ?? "";
  } catch {
    return "";
  }
}
function saveName(name: string): void {
  try {
    localStorage.setItem(NAME_KEY, name);
  } catch {}
}

export interface Actions {
  onPlay: (name: string) => void;
  onChampion: (id: number) => void;
  onSwitchTeam: (team: Team) => void;
  onStart: () => void;
  onAddBot: (team: Team) => void;
  onKickBot: (id: string) => void;
  onLevel: (level: Difficulty) => void;
}

export function App({ sala, ...actions }: { sala: string } & Actions) {
  const s = status.value;
  if (s === "cambiando") return <p class="panel notice">Cambiando de equipo…</p>;
  if (s !== "jugando" && s !== "reconectando") return <Menu sala={sala} onPlay={actions.onPlay} />;
  return (
    <>
      <Header sala={sala} />
      <Diagnostics />
      <Feed />
      {phase.value !== Phase.Waiting && <canvas id="minimapa" class="minimap" {...MINIMAP_SIZE} aria-label="Minimapa" />}
      {phase.value === Phase.Waiting ? <Lobby {...actions} /> : <HeroBar />}
      {phase.value === Phase.Over && <Result />}
      {hero.value.respawn > 0 && phase.value === Phase.Live && (
        <p class="panel notice" role="status">
          Vuelves en {hero.value.respawn} s
        </p>
      )}
      {s === "reconectando" && (
        <p class="panel notice" role="status">
          Conexión perdida. Reconectando…
        </p>
      )}
    </>
  );
}

function Menu({ sala, onPlay }: { sala: string; onPlay: (name: string) => void }) {
  const name = useSignal(loadName());
  const busy = status.value === "conectando";
  return (
    <main class="menu">
      <form
        class="card"
        onSubmit={(e) => {
          e.preventDefault();
          saveName(name.value.trim());
          onPlay(name.value);
        }}
      >
        <h1>Pliegue</h1>
        <p>
          Sala <strong>{sala}</strong>. Comparte el enlace de esta página para que entren tus amigos.
        </p>
        <label for="nombre">Tu nombre</label>
        <input
          id="nombre"
          value={name.value}
          maxLength={MAX_NAME_LENGTH}
          autocomplete="nickname"
          autofocus
          onInput={(e) => (name.value = e.currentTarget.value)}
        />
        <button type="submit" disabled={busy}>
          {busy ? "Entrando…" : "Entrar en la sala"}
        </button>
        {status.value === "error" && (
          <p class="error" role="alert">
            {errorText.value}
          </p>
        )}
      </form>
    </main>
  );
}

function Header({ sala }: { sala: string }) {
  const kills = (team: Team) => roster.value.reduce((n, p) => n + (p.team === team ? p.kills : 0), 0);
  const t = clock.value;
  const copied = useSignal(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(location.href);
      copied.value = true;
      setTimeout(() => (copied.value = false), 1500);
    } catch {
      prompt("Copia el enlace de la sala:", location.href);
    }
  };
  if (phase.value === Phase.Waiting)
    return (
      <div class="panel room">
        <span>
          Sala <strong>{sala}</strong>
        </span>
        <button type="button" onClick={copy}>
          {copied.value ? "Enlace copiado" : "Copiar enlace"}
        </button>
      </div>
    );
  return (
    <div class="panel score">
      <span class="indigo">{kills(Team.Indigo)}</span>
      <time>
        {Math.floor(t / 60)}:{String(t % 60).padStart(2, "0")}
      </time>
      <span class="bermellon">{kills(Team.Bermellon)}</span>
    </div>
  );
}

function Diagnostics() {
  const s = stats.value;
  return (
    <p class="panel stats">
      {s.fps} FPS · {s.ping} ms
    </p>
  );
}

function Feed() {
  return (
    <ul class="feed" role="log">
      {feed.value.map((f) => (
        <li key={f.id} class={`panel ${teamClass(f.team)}`}>
          {f.text}
        </li>
      ))}
    </ul>
  );
}

function Lobby({ onChampion, onSwitchTeam, onStart, onAddBot, onKickBot, onLevel }: Actions) {
  const me = roster.value.find((p) => p.me);
  if (!me) return null;
  const other = me.team === Team.Indigo ? Team.Bermellon : Team.Indigo;
  // Una persona siempre puede ocupar el sitio de un bot.
  const full = roster.value.filter((p) => p.team === other && !p.bot).length >= TEAM_SIZE;
  const gaps = [Team.Indigo, Team.Bermellon].flatMap((team) =>
    Array<Team>(Math.max(0, TEAM_SIZE - roster.value.filter((p) => p.team === team).length)).fill(team),
  );
  return (
    <section class={`panel lobby ${me.team === Team.Indigo ? "right" : "left"}`} aria-label="Preparación">
      <div class="champions">
        {CHAMPIONS.map((c, id) => (
          <button key={id} type="button" class="champion" aria-pressed={me.champion === id} onClick={() => onChampion(id)}>
            <strong>{c.name}</strong> <em>{c.role}</em>
            <span>{c.summary}</span>
          </button>
        ))}
      </div>
      <Abilities champion={me.champion} />
      <div class="teams">
        {[Team.Indigo, Team.Bermellon].map((team) => (
          <TeamList key={team} team={team} onAddBot={onAddBot} onKickBot={onKickBot} />
        ))}
      </div>
      <fieldset class="level">
        <legend>Nivel de los bots</legend>
        {([[Difficulty.Easy, "Fácil"], [Difficulty.Normal, "Normal"]] as const).map(([value, label]) => (
          <label key={value}>
            <input type="radio" name="nivel" checked={level.value === value} onChange={() => onLevel(value)} /> {label}
          </label>
        ))}
      </fieldset>
      <div class="actions">
        <button type="button" onClick={onStart}>
          Empezar partida
        </button>
        <button type="button" class="secondary" disabled={gaps.length === 0} onClick={() => gaps.forEach(onAddBot)}>
          Completar con bots
        </button>
        <button type="button" class="secondary" disabled={full} onClick={() => onSwitchTeam(other)}>
          Pasar a {TEAM_NAMES[other]}
        </button>
        <p>
          <kbd>Clic derecho</kbd> moverse y atacar <kbd>Q W E R</kbd> habilidades <kbd>A</kbd> atacar al más cercano <kbd>S</kbd> parar
        </p>
      </div>
    </section>
  );
}

function Abilities({ champion }: { champion: number }) {
  const c = CHAMPIONS[champion]!;
  return (
    <dl class="abilities">
      <dt>Pasiva</dt>
      <dd>
        <strong>{c.passive.name}.</strong> {c.passive.description}
      </dd>
      {c.abilities.map((a, i) => (
        <>
          <dt>{SLOTS[i]}</dt>
          <dd>
            <strong>{a.name}.</strong> {a.description} <em>{a.cooldown} s</em>
          </dd>
        </>
      ))}
    </dl>
  );
}

function TeamList({ team, onAddBot, onKickBot }: { team: Team } & Pick<Actions, "onAddBot" | "onKickBot">) {
  const list = roster.value.filter((p) => p.team === team);
  return (
    <div>
      <h2 class={teamClass(team)}>{TEAM_NAMES[team]}</h2>
      <ul>
        {list.map((p) => (
          <Player key={p.id} {...p} onKick={p.bot ? () => onKickBot(p.id) : undefined} />
        ))}
        {list.length < TEAM_SIZE && (
          <li>
            <button type="button" class="link" aria-label={`Añadir bot a ${TEAM_NAMES[team]}`} onClick={() => onAddBot(team)}>
              Añadir bot
            </button>
          </li>
        )}
      </ul>
    </div>
  );
}

function Player({ name, champion, connected, bot, me, onKick }: RosterEntry & { onKick?: () => void }) {
  return (
    <li>
      {me ? <strong>{name}</strong> : name} · {CHAMPIONS[champion]!.name}
      {bot && " (bot)"}
      {!connected && " (sin conexión)"}
      {onKick && (
        <button type="button" class="link kick" aria-label={`Quitar a ${name}`} onClick={onKick}>
          Quitar
        </button>
      )}
    </li>
  );
}

function HeroBar() {
  const me = roster.value.find((p) => p.me);
  if (!me) return null;
  const c = CHAMPIONS[me.champion]!;
  const h = hero.value;
  const total = Math.max(h.maxHp, h.hp + h.shield);
  return (
    <section class={`panel hero ${teamClass(me.team)}`} aria-label={c.name}>
      <div class="life">
        <div class="fill" style={{ width: `${(100 * h.hp) / total}%` }} />
        <div class="shield" style={{ width: `${(100 * h.shield) / total}%` }} />
        <span>
          {h.hp} / {h.maxHp}
        </span>
      </div>
      <ol>
        {c.abilities.map((a, i) => {
          const left = cooldowns.value[i]!;
          return (
            <li key={i} class={left > 0 ? "waiting" : ""} title={`${a.name}: ${a.description}`}>
              <kbd>{SLOTS[i]}</kbd>
              <span>{left > 0 ? (left < 1 ? left.toFixed(1) : Math.ceil(left)) : a.name}</span>
              <i style={{ height: `${Math.min(100, (100 * left) / a.cooldown)}%` }} />
            </li>
          );
        })}
      </ol>
      <p>
        {c.name} · {me.kills}/{me.deaths}
      </p>
    </section>
  );
}

function Result() {
  const me = roster.value.find((p) => p.me);
  const won = me?.team === winner.value;
  return (
    <section class="panel result" role="status">
      <h2 class={teamClass(winner.value)}>{won ? "Victoria" : "Derrota"}</h2>
      <p>Gana {TEAM_NAMES[winner.value]}. En unos segundos podréis preparar otra partida.</p>
      <table>
        <thead>
          <tr>
            <th>Jugador</th>
            <th>Bajas</th>
            <th>Muertes</th>
          </tr>
        </thead>
        <tbody>
          {roster.value.map((p) => (
            <tr key={p.id} class={teamClass(p.team)}>
              <td>{p.name}</td>
              <td>{p.kills}</td>
              <td>{p.deaths}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
