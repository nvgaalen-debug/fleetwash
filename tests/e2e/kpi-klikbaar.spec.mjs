// De KPI-tegels boven het dagrooster (totale reistijd, gereden, onderhoudstijd, benutting werktijd,
// waarschuwingen, gereed gemeld) waren puur informatief. Op verzoek zijn ze nu klikbaar: elke tegel
// opent een klein paneel (dezelfde .navg/.navmenu-dropdown als "Meer acties") met een uitsplitsing
// per medewerker (reistijd/km/benutting/onderhoudstijd), of — bij waarschuwingen — de reden per
// waarschuwing, of — bij gereed gemeld — de status per afspraak. Zie viewPlanning()/kpiMedewerkerHtml()/
// kpiWarningsHtml() in js/04-weergave-beheer.js en stKpi() in js/03-medewerker-en-voorstellen.js.
import { test, expect } from "@playwright/test";
import { addDaysStr, seedState, resetServer, openApp } from "./support.mjs";

const DAG = addDaysStr(60);

test("tegel 'totale reistijd' toont een uitsplitsing per medewerker", async ({ page }) => {
  const state = seedState("moeilijk", DAG);
  await resetServer(page.request, state);
  await openApp(page, DAG);
  await page.evaluate(() => { S.tab = "planning"; render(); });

  const tegel = page.locator(".kpis .navg", { has: page.getByText("totale reistijd") });
  await expect(tegel.locator(".navmenu")).toBeHidden();
  await tegel.locator("button.kpi").click();
  const menu = tegel.locator(".navmenu");
  await expect(menu).toBeVisible();

  const namen = await page.evaluate(() => D.workers.map(w => w.name));
  for (const naam of namen) await expect(menu).toContainText(naam);
  await expect(menu).toContainText("rijden");
  await expect(menu).toContainText(/benutting|geen ritten/);
});

test("tegel 'waarschuwingen' toont de reden per waarschuwing en springt naar de medewerker", async ({ page }) => {
  const state = seedState("moeilijk", DAG);
  await resetServer(page.request, state);
  await openApp(page, DAG);
  await page.evaluate(() => { S.tab = "planning"; render(); });

  // Werktijd van de eerste medewerker fors inkorten zodat die gegarandeerd te laat terug is op de
  // standplaats (het rooster staat al vast; dit forceert een overschrijding zonder iets anders te wijzigen).
  const { wid, naam } = await page.evaluate(() => {
    const w = D.workers[0];
    w.end = "08:30";
    save(); render();
    return { wid: w.id, naam: w.name };
  });

  const tegel = page.locator(".kpis .navg", { has: page.getByText("waarschuwingen") });
  await expect(tegel.locator("button.kpi")).toContainText(/[1-9]/);
  await tegel.locator("button.kpi").click();
  const menu = tegel.locator(".navmenu");
  await expect(menu).toBeVisible();
  await expect(menu).toContainText("te laat terug");
  await expect(menu).toContainText(naam);

  await menu.locator("button", { hasText: naam }).first().click();
  expect(await page.evaluate(() => S.wid)).toBe(wid);
});

test("geen waarschuwingen: tegel is niet klikbaar en toont 0", async ({ page }) => {
  const state = seedState("moeilijk", DAG);
  await resetServer(page.request, state);
  await openApp(page, DAG);
  await page.evaluate(() => { S.tab = "planning"; render(); });

  const tegels = page.locator(".kpis .kpi");
  await expect(tegels.filter({ hasText: "waarschuwingen" })).toContainText("0");
  // Zonder waarschuwingen is er geen .navg-wrapper (dus geen dropdown) om deze tegel heen.
  await expect(page.locator(".kpis .navg", { has: page.getByText("waarschuwingen") })).toHaveCount(0);
});

test("tegel 'gereed gemeld' toont de status per afspraak", async ({ page }) => {
  const state = seedState("moeilijk", DAG);
  await resetServer(page.request, state);
  await openApp(page, DAG);
  await page.evaluate(() => { S.tab = "planning"; render(); });

  const eersteKenteken = await page.evaluate(() => {
    const id = Object.values(D.plans[S.date].routes)[0][0];
    STATUS[S.date] = { map: { [id]: { st: "done", name: "Test", at: Date.now() } } };
    render();
    return D.jobs.find(j => j.id === id).plate;
  });

  const tegel = page.locator(".kpis .navg", { has: page.getByText("gereed gemeld") });
  await tegel.locator("button.kpi").click();
  const menu = tegel.locator(".navmenu");
  await expect(menu).toBeVisible();
  await expect(menu).toContainText(eersteKenteken);
  await expect(menu).toContainText("Gereed");
});
