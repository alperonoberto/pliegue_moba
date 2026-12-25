import { TEST_MAP } from "@pliegue/sim";
import { render } from "preact";
import { Game } from "./game.ts";
import { joinMatch, roomCode } from "./net/connection.ts";
import { Scene } from "./render/scene.ts";
import { App } from "./ui/App.tsx";
import { errorText, status } from "./ui/store.ts";

declare global {
  interface Window {
    pliegue?: Game;
  }
}

const sala = roomCode();
const stage = document.getElementById("juego")!;

async function play(name: string): Promise<void> {
  if (status.value === "conectando") return;
  status.value = "conectando";
  try {
    const room = await joinMatch({ sala, name });
    let game: Game | undefined;
    let left = false;
    room.onLeave(() => {
      left = true;
      game?.destroy();
      window.pliegue = undefined;
      errorText.value = "Se ha perdido la conexión con la partida.";
      status.value = "error";
    });
    const scene = await Scene.create(stage, TEST_MAP);
    if (left) {
      scene.destroy();
      return;
    }
    game = new Game(room, scene);
    window.pliegue = game;
    status.value = "jugando";
  } catch (error) {
    console.error(error);
    errorText.value = "No se ha podido entrar. Puede que la sala esté llena o que el servidor no responda.";
    status.value = "error";
  }
}

render(<App sala={sala} onPlay={play} />, document.getElementById("ui")!);
