// Regressietest voor de KPI-/statusrij (.kpis .acts): bij veel tegelijk zichtbare status-chips
// (orsChip-knop "X rijtijden ophalen" + "Handmatig aangepast" + "Gewijzigd na publicatie") op een
// smal scherm moet dit netjes afbreken naar een nieuwe regel, niet buiten het scherm vallen.
// Zie css/app.css (.kpis .acts / .acts-status / .acts-buttons: min-width:0 + media-query).
import { test, expect } from "@playwright/test";
import { addDaysStr, seedState, resetServer, openApp } from "./support.mjs";

const DAG = addDaysStr(60);

test("KPI- en statusrij blijven binnen het scherm, ook met alle statuschips tegelijk op een smal scherm", async ({ page }) => {
  const state = seedState("moeilijk", DAG, { profiel: "technische-dienst", travelSource: "ors" });
  await resetServer(page.request, state);
  await page.setViewportSize({ width: 390, height: 650 });
  await openApp(page, DAG);

  // Forceer dat alle drie de statuschips tegelijk zichtbaar zijn: handmatig aangepast, verouderde
  // publicatie, én (via travelSource 'ors' zonder cache) de orsChip-knop "X rijtijden ophalen".
  await page.evaluate(d => {
    const P = D.plans[d];
    P.edited = Date.now();
    P.pubAt = Date.now() - 999999;
    P.pubSig = "verouderde-signature-zodat-gewijzigd-na-publicatie-chip-toont";
    save(); render();
  }, DAG);

  await expect(page.getByText("rijtijden ophalen", { exact: false })).toBeVisible();
  await expect(page.getByText("Handmatig aangepast", { exact: false })).toBeVisible();
  await expect(page.getByText("Gewijzigd na publicatie", { exact: false })).toBeVisible();
  await expect(page.getByRole("button", { name: /Automatisch plannen/ })).toBeVisible();

  const overflow = await page.evaluate(() => {
    const kpis = document.querySelector(".panel.kpis");
    return kpis ? kpis.scrollWidth - kpis.clientWidth : 0;
  });
  expect(overflow).toBeLessThanOrEqual(1);
});
