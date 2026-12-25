import { defineConfig } from "@playwright/test";

const PORT = 2577;
const LAG_PORT = 2578;

export default defineConfig({
  testDir: "e2e",
  timeout: 60_000,
  fullyParallel: true,
  workers: process.env.CI ? 1 : 2,
  // Todo pasa por la red lenta simulada: 100 ms de ida y vuelta y llegadas irregulares.
  use: { baseURL: `http://localhost:${LAG_PORT}`, viewport: { width: 1280, height: 720 } },
  webServer: [
    { command: `PORT=${PORT} pnpm start`, url: `http://localhost:${PORT}/salud` },
    {
      command: `node tools/lagproxy.ts --rtt 100 --jitter 20 --port ${LAG_PORT} --target ${PORT}`,
      url: `http://localhost:${LAG_PORT}/salud`,
    },
  ],
});
