// Regressietest voor de "flits": bij het (ver)laden van de pagina moest de titel/merknaam heel even
// "Wasroute" tonen voordat de planning van de server binnen was en alles omsprong naar "Servicedienst"
// (deze deployment draait met het profiel technische-dienst). De fix staat in index.html (statische
// titel/merknaam/icoon al op Servicedienst) en js/01-kern.js + js/00-profiel.js (de allereerste
// profielKies-aanroep zet nu alleen de interne staat, zonder de pagina terug te zetten op "wassen").
//
// Deze test vertraagt het antwoord van /api/state expres, zodat er een venster ontstaat waarin de
// planning nog niet binnen is — en controleert dat de titel/merknaam IN dat venster al goed staan,
// niet pas erna.
import { test, expect } from "@playwright/test";
import { resetServer, seedState, offline } from "./support.mjs";

test("titel en merknaam staan al op Servicedienst vóórdat de planning van de server binnen is (geen flits naar Wasroute)", async ({ page, request }) => {
  // Zoals in de echte Servicedienst-deployment: de opgeslagen planning staat al op het profiel
  // technische-dienst (niet een lege/'wassen'-server, anders zegt deze test niets over deze klant).
  const state = seedState("technische-dienst", "2026-11-17");
  await resetServer(request, state);
  await offline(page);

  // /api/state kunstmatig vertragen, zodat er een duidelijk venster is vóór SYNC_READY.
  await page.route("**/api/state", async (route) => {
    await new Promise((r) => setTimeout(r, 1200));
    await route.continue();
  });

  await page.goto("/");

  // Meteen na het laden van de pagina (ruim vóór de 1200ms vertraagde serverreactie) mag er nergens
  // "Wasroute" staan, en moet het al "Servicedienst" zijn.
  await expect(page).toHaveTitle("Servicedienst Planner");
  await expect(page.locator(".brand [data-profiel=naam]")).toHaveText("Servicedienst");
  await expect(page.locator(".brand")).not.toContainText("Wasroute");

  // Ook het wachtscherm zelf ("Planning laden van de server…", #view) mag in dit venster geen
  // "Wasroute" tonen: die kop kwam vroeger uit PRF.titel, dat tijdens dit venster nog op het
  // generieke 'wassen'-profiel staat (zie js/05b-sync.js setLaden).
  await expect(page.locator("#view")).toContainText("Planning laden van de server");
  await expect(page.locator("#view")).toContainText("Servicedienst");
  await expect(page.locator("#view")).not.toContainText("Wasroute");

  // En na het laden van de echte planning blijft dat zo (geen tweede, omgekeerde flits).
  await page.waitForFunction(() => typeof SYNC_READY !== "undefined" && SYNC_READY === true, null, { timeout: 15000 });
  await expect(page).toHaveTitle("Servicedienst Planner");
  await expect(page.locator(".brand [data-profiel=naam]")).toHaveText("Servicedienst");
});
