// Een gearchiveerde dag (zie js/07-archief.js: archiefOpruimen() zet routes={} en P.archived=true) is een
// afgesloten record. replan() (js/04-weergave-beheer.js) wordt op allerlei plekken aangeroepen — onder
// andere na "Instellingen opslaan" / een branche-wissel, met ÁLLE datums uit D.plans (Object.keys(D.plans))
// — en mag een gearchiveerde dag daarbij nooit stilletjes opnieuw doorrekenen.
import { test, expect } from "@playwright/test";
import { addDaysStr, seedState, resetServer, openApp, synced } from "./support.mjs";

const DAG = addDaysStr(60);

test.beforeEach(async ({ request }) => {
  await resetServer(request, seedState("moeilijk", DAG));
});

test("een gearchiveerde dag blijft leeg na 'Instellingen opslaan' (replan van alle datums)", async ({ page }) => {
  await openApp(page, DAG);

  // De dag is al gepland (door het eerste openen van de app); nu archiveren we hem zoals
  // archiefOpruimen() dat zou doen: routes/pinned leegmaken en als afgesloten markeren.
  await page.evaluate(d => {
    const P = D.plans[d];
    P.routes = {}; P.pinned = {}; P.archived = true; delete P.auto; delete P.edited;
    save();
  }, DAG);
  await synced(page);
  expect(await page.evaluate(d => Object.values(D.plans[d].routes).flat().length, DAG)).toBe(0);

  // Instellingen opslaan (zoals na een branche-wissel) roept replan(Object.keys(D.plans)) aan, dus óók
  // voor deze (inmiddels gearchiveerde) dag.
  await page.evaluate(() => { replan(Object.keys(D.plans)); });
  await synced(page);

  // De gearchiveerde dag moet leeg blijven: niet stilletjes opnieuw volgepland.
  const na = await page.evaluate(d => ({ cars: Object.values(D.plans[d].routes).flat().length, archived: !!D.plans[d].archived }), DAG);
  expect(na.archived).toBe(true);
  expect(na.cars).toBe(0);
});

test("replan() blijft wél gewoon werken voor niet-gearchiveerde dagen", async ({ page }) => {
  await openApp(page, DAG);
  const voor = await page.evaluate(d => Object.values(D.plans[d].routes).flat().length, DAG);
  expect(voor).toBeGreaterThan(0);

  await page.evaluate(() => { replan(Object.keys(D.plans)); });
  await synced(page);

  const na = await page.evaluate(d => Object.values(D.plans[d].routes).flat().length, DAG);
  expect(na).toBe(voor);
});
