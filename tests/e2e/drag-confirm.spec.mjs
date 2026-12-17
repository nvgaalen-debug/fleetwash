// Slepen in de dagplanning vraagt sinds kort eerst om bevestiging (confirm()), zodat een afspraak
// niet meer per ongeluk verschuift door een onbedoelde sleepbeweging zonder dat daar iets van
// gemeld wordt. Zie onDrop()/dragConfirmText() in js/06-events.js.
import { test, expect } from "@playwright/test";
import { addDaysStr, seedState, resetServer, openApp, routes, workerOf } from "./support.mjs";

const DAG = addDaysStr(60);

test.beforeEach(async ({ request }) => {
  await resetServer(request, seedState("moeilijk", DAG));
});

test("slepen naar een andere medewerker vraagt om bevestiging mét klantnaam", async ({ page }) => {
  await openApp(page, DAG);
  const deurne = ["O-501-EE", "O-502-EE", "O-503-EE"];
  const van = await workerOf(page, DAG, "O-502-EE");
  const naar = van === "L" ? "T" : "L";
  const klant = await page.evaluate(id => {
    const j = JOB[id], l = LOC[j.locationId];
    return CUS[l.customerId].name;
  }, "O-502-EE");

  let dialogMessage = null;
  page.removeAllListeners("dialog");
  page.once("dialog", d => { dialogMessage = d.message(); d.accept(); });

  const bron = page.locator(`.blk.job[data-drag*="O-502-EE"]`);
  const doel = page.locator(`[data-drop^="row:${naar}"]`).first();
  await bron.scrollIntoViewIfNeeded();
  await bron.dragTo(doel, { targetPosition: { x: 40, y: 10 } });

  await expect.poll(() => dialogMessage).not.toBeNull();
  expect(dialogMessage).toContain(klant);
  expect(dialogMessage).toContain("verplaatsen naar");

  // Bevestigd: het hele bezoek is echt verhuisd.
  const na = await Promise.all(deurne.map(id => workerOf(page, DAG, id)));
  expect(new Set(na)).toEqual(new Set([naar]));
});

test("de sleepactie annuleren laat de planning ongemoeid", async ({ page }) => {
  await openApp(page, DAG);
  const voor = await routes(page, DAG);
  const van = await workerOf(page, DAG, "O-502-EE");
  const naar = van === "L" ? "T" : "L";

  page.removeAllListeners("dialog");
  page.once("dialog", d => d.dismiss());

  const bron = page.locator(`.blk.job[data-drag*="O-502-EE"]`);
  const doel = page.locator(`[data-drop^="row:${naar}"]`).first();
  await bron.scrollIntoViewIfNeeded();
  await bron.dragTo(doel, { targetPosition: { x: 40, y: 10 } });

  // Niets veranderd: geannuleerd betekent geannuleerd.
  await page.waitForTimeout(300);
  const na = await routes(page, DAG);
  expect(na).toEqual(voor);
  expect(await workerOf(page, DAG, "O-502-EE")).toBe(van);
});

test("uit de planning slepen ('Niet ingepland') vraagt ook om bevestiging", async ({ page }) => {
  await openApp(page, DAG);
  await page.evaluate(() => { S.tab = "planning"; render(); });

  let gevraagd = false;
  page.removeAllListeners("dialog");
  page.once("dialog", d => { gevraagd = true; d.dismiss(); });

  const bron = page.locator(`.blk.job[data-drag*="O-502-EE"]`);
  const unZone = page.locator('[data-drop="un"]');
  await bron.scrollIntoViewIfNeeded();
  await unZone.first().scrollIntoViewIfNeeded();
  await bron.dragTo(unZone.first());
  await expect.poll(() => gevraagd).toBe(true);
});
