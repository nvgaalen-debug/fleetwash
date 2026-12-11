// "Voorbeelddata verwijderen" (Beheer > Gegevens en back-up): haalt alleen de meegeleverde
// voorbeeldklanten/-locaties/-opdrachten weg (herkenbaar aan hun gegenereerde id's, zie
// isSample()/removeSample() in js/05-import-en-bc.js). In tegenstelling tot "Voorbeelddata
// herstellen" vervangt dit niet alles: eigen medewerkers, instellingen en al gepubliceerde
// ritten/berichten van de medewerker-app blijven staan.
import { test, expect } from "@playwright/test";
import { resetServer, openApp, seedState } from "./support.mjs";

test("Voorbeelddata verwijderen haalt de voorbeeldklanten, -locaties en -opdrachten weg", async ({ page, request }) => {
  await resetServer(request); // server leeg -> app vult zelf de voorbeelddata (profiel wassen)
  await openApp(page, "2026-01-05");

  await expect.poll(() => page.evaluate(() => isSample())).toBe(true);
  const voorAantal = await page.evaluate(() => D.customers.length);
  expect(voorAantal).toBeGreaterThan(0);

  await page.locator(`[data-act=navto][data-to="instellingen:data"]`).evaluate(b => b.click());
  const knop = page.locator(`[data-act="removesample"]`);
  await knop.click(); // eerste klik: alleen wapenen
  await expect(knop).toContainText("Klik nogmaals");
  await knop.click(); // tweede klik: daadwerkelijk verwijderen
  await expect(page.locator("#toast")).toContainText("Voorbeelddata verwijderd");

  await expect.poll(() => page.evaluate(() => isSample())).toBe(false);
  expect(await page.evaluate(() => D.customers.length)).toBe(0);
  expect(await page.evaluate(() => D.locations.length)).toBe(0);
  expect(await page.evaluate(() => D.jobs.length)).toBe(0);
});

test("Voorbeelddata verwijderen laat echte medewerkers en gepubliceerde ritten met rust", async ({ page, request }) => {
  await resetServer(request);
  await openApp(page, "2026-01-05");

  // Publiceer naar medewerkers, zoals een planner die de app al gebruikt naast de voorbeelddata.
  await page.getByRole("button", { name: "Publiceer naar medewerkers" }).click();
  await page.locator("#modal").getByRole("button", { name: "Publiceren" }).click();
  await expect(page.locator("#toast")).toContainText(/ublic/);
  const aantalMedewerkers = await page.evaluate(() => D.workers.length);

  const voor = await (await request.get("/__test/blobs?c=wasroute")).json();
  expect(voor.some(k => k.startsWith("route/"))).toBe(true);

  await page.locator(`[data-act=navto][data-to="instellingen:data"]`).evaluate(b => b.click());
  const knop = page.locator(`[data-act="removesample"]`);
  await knop.click();
  await knop.click();
  await expect(page.locator("#toast")).toContainText("Voorbeelddata verwijderd");

  // Medewerkers blijven bestaan en de al gepubliceerde ritten op de server worden niet opgeschoond
  // (dat is iets anders dan de voorbeelddata zelf verwijderen).
  expect(await page.evaluate(() => D.workers.length)).toBe(aantalMedewerkers);
  const na = await (await request.get("/__test/blobs?c=wasroute")).json();
  expect(na.some(k => k.startsWith("route/"))).toBe(true);
});

test("Voorbeelddata verwijderen zonder voorbeelddata: duidelijke melding, niets stuk", async ({ page, request }) => {
  await resetServer(request);
  await openApp(page, "2026-01-05");

  await page.locator(`[data-act=navto][data-to="instellingen:data"]`).evaluate(b => b.click());
  const knop = page.locator(`[data-act="removesample"]`);
  await knop.click();
  await knop.click();
  await expect(page.locator("#toast")).toContainText("Voorbeelddata verwijderd");

  // Nu is er geen voorbeelddata meer: nogmaals klikken mag niets stukmaken en moet dat ook zeggen.
  await knop.click(); // wapenen
  await knop.click(); // "verwijderen" op een lege set
  await expect(page.locator("#toast")).toContainText("Geen voorbeelddata gevonden");
  expect(await page.evaluate(() => D.customers.length)).toBe(0);
});

// Gemeld: op deze Servicedienst-deployment (profiel technische-dienst) gaf "Voorbeelddata verwijderen"
// na "Voorbeelddata herstellen" toch "Geen voorbeelddata gevonden", terwijl de voorbeelddata er duidelijk
// was. Oorzaak: isSample() herkende alleen de voorbeelddata van het wasprofiel (een vaste klantnaam
// "Autobedrijf Van Dijk"), niet die van andere profielen. Fix: isSample() kijkt nu naar de gegenereerde
// id's, hetzelfde kenmerk dat removeSample() al gebruikte, en werkt dus voor elk profiel.
test("Voorbeelddata verwijderen werkt ook na 'Voorbeelddata herstellen' bij het profiel technische dienst", async ({ page, request }) => {
  await resetServer(request, seedState("technische-dienst", "2026-01-05"));
  await openApp(page, "2026-01-05");

  await page.locator(`[data-act=navto][data-to="instellingen:data"]`).evaluate(b => b.click());
  const herstel = page.locator(`[data-act="reset"]`);
  await herstel.click();
  await herstel.click();
  await expect(page.locator("#toast")).toContainText("Voorbeelddata hersteld");
  await expect.poll(() => page.evaluate(() => isSample())).toBe(true);

  const verwijder = page.locator(`[data-act="removesample"]`);
  await verwijder.click();
  await verwijder.click();
  await expect(page.locator("#toast")).toContainText("Voorbeelddata verwijderd");
  expect(await page.evaluate(() => D.customers.length)).toBe(0);
});
