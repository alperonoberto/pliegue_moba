import { expect, test, type Browser, type Page } from "@playwright/test";

async function enter(browser: Browser, sala: string, name: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  page.on("pageerror", (e) => {
    throw e;
  });
  await page.goto(`/?sala=${sala}`);
  await page.getByLabel("Tu nombre").fill(name);
  await page.getByRole("button", { name: "Entrar en la sala" }).click();
  await page.waitForFunction(() => (window as any).pliegue?.inspect().me);
  return page;
}

const inspect = (page: Page) => page.evaluate(() => (window as any).pliegue.inspect());
const distance = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);

test("dos jugadores comparten sala con 100 ms de latencia", async ({ browser }) => {
  const ana = await enter(browser, "prueba1", "Ana");
  const berto = await enter(browser, "prueba1", "Berto");
  await expect(ana.getByText("2/6")).toBeVisible();
  await ana.waitForTimeout(1500);

  // Tiempo entre el clic y el primer movimiento en pantalla, medido dentro del navegador.
  const measure = ana.evaluate(
    () =>
      new Promise<{ local: number; server: number }>((resolve) => {
        const game = (window as any).pliegue;
        const start = game.inspect();
        const mine = (s: any) => s.server.find((u: any) => u.mine);
        let clickedAt = 0;
        let local = 0;
        document.addEventListener("pointerdown", () => (clickedAt = performance.now()), { capture: true, once: true });
        const check = () => {
          const s = game.inspect();
          const now = performance.now();
          if (!local && Math.hypot(s.me.x - start.me.x, s.me.y - start.me.y) > 0.5) local = now - clickedAt;
          if (local && mine(s).x !== mine(start).x) return resolve({ local, server: now - clickedAt });
          requestAnimationFrame(check);
        };
        requestAnimationFrame(check);
      }),
  );
  await ana.waitForTimeout(100);
  await ana.mouse.click(1000, 300, { button: "right" });
  const response = await measure;
  console.log(`Respuesta local: ${response.local.toFixed(0)} ms; confirmación del servidor: ${response.server.toFixed(0)} ms`);
  expect(response.server).toBeGreaterThan(90);
  expect(response.local).toBeLessThan(response.server);

  // Clics seguidos y cambios de dirección, como en una partida.
  for (const [x, y] of [[300, 200], [900, 600], [640, 100], [1100, 360]] as const) {
    await ana.mouse.click(x, y, { button: "right" });
    await ana.waitForTimeout(350);
  }
  await ana.screenshot({ path: "test-results/ana.png" });
  await berto.screenshot({ path: "test-results/berto.png" });

  await ana.keyboard.press("s");
  await ana.waitForTimeout(1500);
  const a = await inspect(ana);
  const b = await inspect(berto);
  const truth = a.server.find((u: any) => u.mine);
  expect(distance(a.me, truth)).toBeLessThan(1);
  expect(distance(b.others[0], truth)).toBeLessThan(1);
  console.log("Diagnóstico de Ana:", a.stats);
});

test("quien pierde la conexión vuelve a su sitio", async ({ browser }) => {
  const ana = await enter(browser, "prueba2", "Ana");
  await ana.waitForTimeout(1500);
  await ana.mouse.click(900, 360, { button: "right" });
  await ana.waitForTimeout(800);
  await ana.evaluate(() => (window as any).pliegue.room.connection.close(4010));
  await expect(ana.getByText("Reconectando")).toBeVisible();
  await expect(ana.getByText("Reconectando")).toBeHidden({ timeout: 15_000 });
  await ana.mouse.click(400, 360, { button: "right" });
  await ana.waitForTimeout(400);
  await ana.keyboard.press("s");
  await ana.waitForTimeout(1000);
  const s = await inspect(ana);
  expect(s.server).toHaveLength(1);
  expect(distance(s.me, s.server[0])).toBeLessThan(1);
});
