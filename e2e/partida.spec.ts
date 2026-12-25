import { expect, test, type Browser, type Page } from "@playwright/test";

type Point = { x: number; y: number };

async function enter(browser: Browser, sala: string, name: string): Promise<Page> {
  // Ventana pequeña: aquí se dibuja por software y así no se ahoga la máquina.
  const page = await (await browser.newContext({ viewport: { width: 960, height: 540 } })).newPage();
  page.on("pageerror", (e) => {
    throw e;
  });
  await page.goto(`/?sala=${sala}`);
  await page.getByLabel("Tu nombre").fill(name);
  await page.getByRole("button", { name: "Entrar en la sala" }).click();
  await page.waitForFunction(() => (window as any).pliegue?.inspect().me);
  return page;
}

// Playwright no cierra solo los contextos creados a mano, y cada partida abierta sigue dibujando.
test.afterEach(async ({ browser }) => {
  await Promise.all(browser.contexts().map((c) => c.close()));
});

const inspect = (page: Page) => page.evaluate(() => (window as any).pliegue.inspect());
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
async function rightClick(page: Page, p: Point) {
  const s: Point = await page.evaluate((q) => (window as any).pliegue.toScreen(q), p);
  await page.mouse.click(s.x, s.y, { button: "right" });
}

test("dos amigos preparan y juegan una partida con 100 ms de latencia", async ({ browser }) => {
  const ana = await enter(browser, "prueba1", "Ana");
  const berto = await enter(browser, "prueba1", "Berto");
  await expect(ana.getByText("Berto · Dardo")).toBeVisible();
  await ana.getByRole("button", { name: /^Grapa/ }).click();
  await expect(berto.getByText("Ana · Grapa")).toBeVisible();
  await ana.getByRole("button", { name: "Empezar partida" }).click();
  await expect(berto.getByRole("region", { name: "Dardo" })).toBeVisible();

  // La niebla: cada uno en su base, no se ven.
  const heroes = (s: any) => s.units.filter((u: any) => u.kind === 0);
  expect(heroes(await inspect(ana))).toHaveLength(1);
  expect(heroes(await inspect(berto))).toHaveLength(1);

  // Tiempo entre el clic y el primer movimiento en pantalla, medido dentro del navegador.
  const measure = ana.evaluate(
    () =>
      new Promise<{ local: number; server: number }>((resolve) => {
        const game = (window as any).pliegue;
        const start = game.inspect();
        let clickedAt = 0;
        let local = 0;
        document.addEventListener("pointerdown", () => (clickedAt = performance.now()), { capture: true, once: true });
        const check = () => {
          const s = game.inspect();
          const now = performance.now();
          if (!local && Math.hypot(s.me.x - start.me.x, s.me.y - start.me.y) > 0.5) local = now - clickedAt;
          if (local && (s.truth.x !== start.truth.x || s.truth.y !== start.truth.y)) return resolve({ local, server: now - clickedAt });
          requestAnimationFrame(check);
        };
        requestAnimationFrame(check);
      }),
  );
  await ana.waitForTimeout(100);
  await rightClick(ana, { x: 500, y: 700 });
  const response = await measure;
  console.log(`Respuesta local: ${response.local.toFixed(0)} ms; confirmación del servidor: ${response.server.toFixed(0)} ms`);
  expect(response.server).toBeGreaterThan(90);
  expect(response.local).toBeLessThan(response.server);

  // Clics seguidos, un salto y parada.
  for (const [x, y] of [[700, 600], [900, 700], [500, 500]] as const) {
    await rightClick(ana, { x, y });
    await ana.waitForTimeout(250);
  }
  await ana.keyboard.press("e");
  await ana.waitForTimeout(700);
  await ana.keyboard.press("s");
  await ana.waitForTimeout(1200);
  const s = await inspect(ana);
  expect(distance(s.me, s.truth)).toBeLessThan(1);
  // Gastó el salto y la habilidad está en recarga.
  await expect(ana.getByRole("region", { name: "Grapa" }).locator("li.waiting")).toHaveCount(1);

  // Las oleadas salen para los dos equipos.
  await expect.poll(async () => (await inspect(ana)).units.filter((u: any) => u.kind >= 1 && u.kind <= 3 && u.team === 0).length, { timeout: 10_000 }).toBeGreaterThanOrEqual(6);
});

test("quien pierde la conexión vuelve a su sitio", async ({ browser }) => {
  const ana = await enter(browser, "prueba2", "Ana");
  await ana.waitForTimeout(1500);
  await ana.evaluate(() => (window as any).pliegue.room.connection.close(4010));
  await expect(ana.getByText("Reconectando")).toBeVisible();
  await expect(ana.getByText("Reconectando")).toBeHidden({ timeout: 15_000 });
  const before = await inspect(ana);
  await rightClick(ana, { x: before.me.x + 200, y: before.me.y - 200 });
  await ana.waitForTimeout(1800);
  const s = await inspect(ana);
  expect(distance(s.me, before.me)).toBeGreaterThan(250);
  expect(distance(s.me, s.truth)).toBeLessThan(1);
});

test("se puede cambiar de equipo antes de empezar", async ({ browser }) => {
  const ana = await enter(browser, "prueba3", "Ana");
  const berto = await enter(browser, "prueba3", "Berto");
  await ana.getByRole("button", { name: "Pasar a Bermellón" }).click();
  await expect(ana.getByRole("button", { name: "Pasar a Índigo" })).toBeVisible();
  // Ahora son aliados y se ven.
  await expect.poll(async () => (await inspect(berto)).units.filter((u: any) => u.kind === 0).length).toBe(2);
});

test("una persona sola juega contra bots, y al recargar la página conserva su sitio", async ({ browser }) => {
  const ana = await enter(browser, "prueba4", "Ana");
  await ana.getByRole("button", { name: "Completar con bots" }).click();
  await expect(ana.getByText("(bot)")).toHaveCount(5);
  await ana.getByRole("button", { name: /^Quitar a/ }).first().click();
  await expect(ana.getByText("(bot)")).toHaveCount(4);
  await ana.getByRole("radio", { name: "Fácil" }).check();
  await ana.getByRole("button", { name: "Empezar partida" }).click();
  const { me } = await inspect(ana);
  // Su aliado bot sale de la base por su cuenta.
  await expect.poll(async () => (await inspect(ana)).units.some((u: any) => u.kind === 0 && u.id !== me.id && u.x > 900), { timeout: 15_000 }).toBe(true);

  await ana.reload();
  await ana.waitForFunction(() => (window as any).pliegue?.inspect().me);
  const back = await inspect(ana);
  expect(back.phase).toBe(1);
  // Al recuperar el sitio vuelve a mandar la persona: la orden se cumple.
  await rightClick(ana, { x: back.me.x, y: back.me.y - 250 });
  await ana.waitForTimeout(1500);
  const s = await inspect(ana);
  expect(back.me.y - s.me.y).toBeGreaterThan(150);
  expect(distance(s.me, s.truth)).toBeLessThan(1);
});
