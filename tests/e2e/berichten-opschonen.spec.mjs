// "Berichten opschonen" bij Beheer > Gegevens > Archief: berichten van een gekozen periode
// gericht verwijderen, naast de al bestaande "Foto's opschonen" op dezelfde pagina.
import { test, expect } from "@playwright/test";
import { addDaysStr, seedState, resetServer, openApp } from "./support.mjs";

const DAG = addDaysStr(60);
// Berichten krijgen hun "at" van de echte serverklok op het moment van versturen (niet van DAG),
// dus het opschoon-bereik moet vandaag dekken, niet de (toekomstige) planningsdatum DAG.
const VANDAAG = new Date().toISOString().slice(0, 10);

test.beforeEach(async ({ request }) => {
  await resetServer(request, seedState("moeilijk", DAG));
});

test("stuurt een bericht, ruimt het op via de archiefpagina en het verdwijnt bij de medewerker", async ({ page, request }) => {
  await openApp(page, DAG);
  const wid = await page.evaluate(() => D.workers[0].id);

  // Eerst publiceren: pas dan krijgt de medewerker een token (nodig om /api/berichten?t= te kunnen lezen).
  await page.getByRole("button", { name: "Publiceer naar medewerkers" }).click();
  await page.locator("#modal").getByRole("button", { name: "Publiceren" }).click();
  await expect(page.locator("#toast")).toContainText(/ublic/);

  // Een bericht versturen vanuit de app zelf, zodat het precies zo is opgeslagen als in het echt.
  await page.evaluate(() => { S.tab = "planning"; render(); });
  const r = await request.post("/api/berichten", {
    headers: { "x-app-password": "" },
    data: { action: "send", wids: [wid], text: "Let op: gewijzigde planning vandaag." },
  });
  expect(r.ok()).toBe(true);

  const voor = await (await request.get(`/api/berichten?t=${await page.evaluate(w => WRK[w].token, wid)}`)).json();
  expect(voor.messages.length).toBe(1);

  await page.locator(`[data-act=navto][data-to="instellingen:archief"]`).evaluate(b => b.click());
  await expect(page.getByText("Berichten opschonen")).toBeVisible();
  await page.locator("#berVan").fill(VANDAAG);
  await page.locator("#berTot").fill(VANDAAG);
  await page.locator("[data-act=berichtenwis]").click();
  await expect(page.locator("#toast")).toContainText("1 berichten verwijderd");

  const token = await page.evaluate(w => WRK[w].token, wid);
  const na = await (await request.get(`/api/berichten?t=${token}`)).json();
  expect(na.messages.length).toBe(0);
});

test("datumbereik buiten het bericht om: bericht blijft staan", async ({ page, request }) => {
  await openApp(page, DAG);
  const wid = await page.evaluate(() => D.workers[0].id);
  await page.getByRole("button", { name: "Publiceer naar medewerkers" }).click();
  await page.locator("#modal").getByRole("button", { name: "Publiceren" }).click();
  await expect(page.locator("#toast")).toContainText(/ublic/);
  await request.post("/api/berichten", { headers: { "x-app-password": "" }, data: { action: "send", wids: [wid], text: "Hoi" } });

  await page.locator(`[data-act=navto][data-to="instellingen:archief"]`).evaluate(b => b.click());
  await page.locator("#berVan").fill("2026-01-01");
  await page.locator("#berTot").fill("2026-01-31");
  await page.locator("[data-act=berichtenwis]").click();
  await expect(page.locator("#toast")).toContainText("0 berichten verwijderd");

  const token = await page.evaluate(w => WRK[w].token, wid);
  const na = await (await request.get(`/api/berichten?t=${token}`)).json();
  expect(na.messages.length).toBe(1);
});
