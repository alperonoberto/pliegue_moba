import { MAX_NAME_LENGTH, MAX_PLAYERS } from "@pliegue/protocol";
import { useSignal } from "@preact/signals";
import { errorText, players, stats, status } from "./store.ts";

const NAME_KEY = "pliegue.nombre";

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

export function App({ sala, onPlay }: { sala: string; onPlay: (name: string) => void }) {
  const s = status.value;
  if (s === "jugando" || s === "reconectando") return <Hud sala={sala} />;
  return <Menu sala={sala} onPlay={onPlay} />;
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

function Hud({ sala }: { sala: string }) {
  const s = stats.value;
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
  return (
    <>
      <div class="panel room">
        <span>
          Sala <strong>{sala}</strong> · {players.value}/{MAX_PLAYERS}
        </span>
        <button type="button" onClick={copy}>
          {copied.value ? "Enlace copiado" : "Copiar enlace"}
        </button>
      </div>
      <dl class="panel stats">
        <dt>Latencia</dt>
        <dd>{s.ping} ms</dd>
        <dt>Imágenes por segundo</dt>
        <dd>{s.fps}</dd>
        <dt>Retraso de los demás</dt>
        <dd>{s.delay} ms</dd>
        <dt>Última corrección</dt>
        <dd>{s.lastCorrection.toFixed(1)} u</dd>
      </dl>
      <p class="panel help">
        <kbd>Clic derecho</kbd> moverse <kbd>S</kbd> parar
      </p>
      {status.value === "reconectando" && (
        <p class="panel notice" role="status">
          Conexión perdida. Reconectando…
        </p>
      )}
    </>
  );
}
