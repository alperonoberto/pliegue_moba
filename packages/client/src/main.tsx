import type { JoinOptions } from "@pliegue/protocol";
import { MAP, type Team } from "@pliegue/sim";
import { render } from "preact";
import { Game } from "./game.ts";
import { joinMatch, roomCode, send, type MatchRoom } from "./net/connection.ts";
import { Scene } from "./render/scene.ts";
import { App } from "./ui/App.tsx";
import { errorText, roster, status, type Status } from "./ui/store.ts";

declare global {
  interface Window {
    /** Partida en curso, para las pruebas de navegador. */
    pliegue?: Game;
  }
}

const sala = roomCode();
const stage = document.getElementById("juego")!;
let room: MatchRoom | undefined;

async function play(options: Omit<JoinOptions, "sala">, busy: Status = "conectando"): Promise<void> {
  if (status.value === "conectando" || status.value === "cambiando") return;
  status.value = busy;
  try {
    const joined = await joinMatch({ sala, ...options });
    room = joined;
    let game: Game | undefined;
    let left = false;
    joined.onLeave(() => {
      left = true;
      game?.destroy();
      window.pliegue = undefined;
      if (room !== joined || status.value === "cambiando") return;
      errorText.value = "Se ha perdido la conexión con la partida.";
      status.value = "error";
    });
    const scene = await Scene.create(stage, MAP);
    if (left) {
      scene.destroy();
      return;
    }
    game = new Game(joined, scene);
    window.pliegue = game;
    status.value = "jugando";
  } catch (error) {
    console.error(error);
    errorText.value = "No se ha podido entrar. Puede que la sala esté llena o que el servidor no responda.";
    status.value = "error";
  }
}

/** Cambiar de equipo es salir y volver a entrar: así la niebla del otro equipo empieza de cero. */
async function switchTeam(team: Team): Promise<void> {
  const me = roster.value.find((p) => p.me);
  if (!room || !me || status.value !== "jugando") return;
  const old = room;
  room = undefined;
  await old.leave();
  await play({ name: me.name, champion: me.champion, team }, "cambiando");
}

render(
  <App
    sala={sala}
    onPlay={(name) => play({ name })}
    onChampion={(id) => room && send.champion(room, id)}
    onSwitchTeam={switchTeam}
    onStart={() => room && send.start(room)}
  />,
  document.getElementById("ui")!,
);
