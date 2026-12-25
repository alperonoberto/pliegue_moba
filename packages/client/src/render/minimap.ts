import { isMinion, isStructure, MAP, Team, type Kind } from "@pliegue/sim";
import type { UnitView } from "./unitView.ts";

const COLORS = { [Team.Indigo]: "#2a3b8f", [Team.Bermellon]: "#c03a22" };
const WIDTH = 280;
const SCALE = WIDTH / MAP.width;

export const MINIMAP_SIZE = { width: WIDTH, height: Math.round(MAP.height * SCALE) };

/** Plano pequeño en un lienzo 2D aparte. Se redibuja unas pocas veces por segundo. */
export function drawMinimap(canvas: HTMLCanvasElement, units: Iterable<UnitView>, me: UnitView | undefined): void {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.fillStyle = "#f3ecdc";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "#c9ae7e";
  for (const w of MAP.walls) ctx.fillRect(w.x * SCALE, w.y * SCALE, w.w * SCALE, w.h * SCALE);
  for (const u of units) {
    const kind = u.state.kind as Kind;
    const size = isMinion(kind) ? 3 : isStructure(kind) ? 9 : 8;
    ctx.fillStyle = COLORS[u.state.team as Team];
    const x = u.x * SCALE;
    const y = u.y * SCALE;
    if (isStructure(kind) || isMinion(kind)) ctx.fillRect(x - size / 2, y - size / 2, size, size);
    else {
      ctx.beginPath();
      ctx.arc(x, y, size / 2, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  if (me) {
    ctx.strokeStyle = "#2b2620";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(me.x * SCALE, me.y * SCALE, 7, 0, Math.PI * 2);
    ctx.stroke();
  }
}
