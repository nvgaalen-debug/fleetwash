// Regressietest: naast de planner (index.html, zie profiel-geen-flits.spec.mjs) had de medewerker-app
// (medewerker.html, "Mijn Wasroute") dezelfde flits-bug. De statische titel/merknaam/icoon stonden nog
// hardcoded op het wasprofiel, en de allereerste profielKies('wassen')-aanroep overschreef die (toen nog
// toevallig goede) staat niet omdat hij wél muteerde — pas als /api/mijn-planning binnen was en het echte
// profiel bekend werd, sprong de pagina om naar "Servicedienst". Fix: statische markup al op Servicedienst,
// plus profielKies('wassen', true) zodat de eerste aanroep alleen de interne staat (PRF/T) zet.
import { test, expect } from "@playwright/test";
import { resetServer, offline } from "./support.mjs";

const TOKEN = "e2etokenmedewerker0001";
const DAG = "2026-11-17";

test("titel en merknaam in de medewerker-app staan al op Servicedienst vóórdat de eigen planning binnen is", async ({ page, request }) => {
  await resetServer(request);
  // Publiceer rechtstreeks via de API een link + rit voor een medewerker met het technische-dienst-profiel,
  // zoals een planner die deze Servicedienst-deployment al gebruikt.
  const pub = await request.post("/api/publiceer", {
    data: {
      tokens: [{ token: TOKEN, wid: "w1", name: "Robin" }],
      days: [{ date: DAG, routes: [{ profiel: "technische-dienst", worker: { id: "w1", name: "Robin" }, visits: [] }] }],
    },
  });
  expect(pub.ok()).toBe(true);

  await offline(page);
  // /api/mijn-planning kunstmatig vertragen, zodat er een duidelijk venster is vóór de echte rit (met het
  // echte profiel) binnen is.
  await page.route("**/api/mijn-planning*", async (route) => {
    await new Promise((r) => setTimeout(r, 1200));
    await route.continue();
  });

  await page.goto(`/medewerker.html?t=${TOKEN}`);

  // Meteen na het laden, ruim vóór de vertraagde serverreactie, mag er nergens "Wasroute" staan.
  await expect(page).toHaveTitle("Mijn Servicedienst");
  await expect(page.locator(".brand [data-profiel=appNaam]")).toHaveText("Mijn Servicedienst");
  await expect(page.locator(".brand")).not.toContainText("Wasroute");

  // En na het binnenkomen van de echte rit (met profiel technische-dienst) blijft dat zo.
  await page.waitForTimeout(1500);
  await expect(page).toHaveTitle("Mijn Servicedienst");
  await expect(page.locator(".brand [data-profiel=appNaam]")).toHaveText("Mijn Servicedienst");
});
