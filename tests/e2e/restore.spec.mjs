// Regressietest voor een gemelde bug: na "Back-up terugzetten" leek de voorbeelddata (autowas-profiel)
// verdwenen. Oorzaak: de restore-functie zette D wel terug, maar sprong niet mee naar een datum waarop
// de teruggezette data daadwerkelijk staat — in tegenstelling tot "Voorbeelddata herstellen", die dat
// wel doet. Als je op een andere datum stond, toonde de planning dus niets, terwijl de data er wél was.
import { test, expect } from "@playwright/test";
import { resetServer, openApp, offline } from "./support.mjs";

test("Back-up terugzetten springt mee naar een datum met data (zoals Voorbeelddata herstellen al deed)", async ({ page, request }) => {
  await resetServer(request);
  // Open de app op een datum ver van de voorbeelddata, zoals een gebruiker die net een willekeurige dag bekijkt.
  await openApp(page, "2026-01-05");

  // Een back-up van het autowas-profiel, zoals "Back-up kopiëren" die zou opleveren (drie weken voorbeelddata,
  // eerste dag 2026-10-26).
  const backup = await page.evaluate(() => JSON.stringify(sample("wassen")));
  const eersteDatum = JSON.parse(backup).jobs[0].date;
  expect(eersteDatum).toBe("2026-10-26");

  await page.locator(`[data-act=navto][data-to="instellingen:data"]`).evaluate(b => b.click());
  await page.locator(`[data-act="restore"]`).click();
  await page.locator("#f_csv").fill(backup);
  await page.locator('#dlgF button[type="submit"]').click();
  await expect(page.locator("#toast")).toContainText("Back-up teruggezet");

  // De planning moet nu op de datum van de teruggezette data staan, niet op de oude 2026-01-05.
  await expect.poll(() => page.evaluate(() => S.date)).toBe(eersteDatum);
  await page.locator(`[data-act=navto][data-to="planning"]`).first().evaluate(b => b.click());
  await expect(page.locator(".blk.job").first()).toBeVisible();
});

// Gemeld na bovenstaande fix: berichten (en foto's, meldingen, gepubliceerde ritten) van de
// medewerker-app worden niet opgeschoond bij "Back-up terugzetten" — die staan los van D en worden
// dus niet geraakt door alleen D te vervangen. Fix: de restore-handler roept nu ook POST
// /api/opschonen aan (zie js/05b-sync.js en api/src/functions/planning.mjs).
test("Back-up terugzetten ruimt ook berichten, meldingen en gepubliceerde ritten van de medewerker-app op", async ({ page, request }) => {
  await resetServer(request);
  await openApp(page, "2026-01-05");

  // Publiceer naar medewerkers en stuur een bericht, zoals een planner die de app al een tijdje gebruikt.
  await page.getByRole("button", { name: "Publiceer naar medewerkers" }).click();
  await page.locator("#modal").getByRole("button", { name: "Publiceren" }).click();
  await expect(page.locator("#toast")).toContainText(/ublic/);
  await page.evaluate(async () => {
    const wid = D.workers[0].id;
    await withPw(() => api("/api/berichten", { method: "POST", body: JSON.stringify({ action: "send", wids: [wid], text: "Let op: nieuwe auto vandaag", urgent: false }) }));
  });

  const voor = await (await request.get("/__test/blobs?c=wasroute")).json();
  expect(voor.some(k => k.startsWith("token/"))).toBe(true);
  expect(voor.some(k => k.startsWith("route/"))).toBe(true);
  expect(voor.some(k => k.startsWith("msg/"))).toBe(true);

  // Terugzetten van een (lege) back-up...
  const backup = await page.evaluate(() => JSON.stringify(sample("wassen")));
  await page.locator(`[data-act=navto][data-to="instellingen:data"]`).evaluate(b => b.click());
  await page.locator(`[data-act="restore"]`).click();
  await page.locator("#f_csv").fill(backup);
  await page.locator('#dlgF button[type="submit"]').click();
  await expect(page.locator("#toast")).toContainText("Back-up teruggezet");

  // ...moet ook de medewerker-app-data van ervoor wegvegen.
  await expect.poll(async () => (await (await request.get("/__test/blobs?c=wasroute")).json())
    .some(k => /^(token|route|status|msg|pod)\//.test(k))
  ).toBe(false);
});

test("Voorbeelddata herstellen ruimt ook berichten en gepubliceerde ritten van de medewerker-app op", async ({ page, request }) => {
  await resetServer(request);
  await openApp(page, "2026-01-05");

  await page.getByRole("button", { name: "Publiceer naar medewerkers" }).click();
  await page.locator("#modal").getByRole("button", { name: "Publiceren" }).click();
  await expect(page.locator("#toast")).toContainText(/ublic/);

  const voor = await (await request.get("/__test/blobs?c=wasroute")).json();
  expect(voor.some(k => k.startsWith("route/"))).toBe(true);

  await page.locator(`[data-act=navto][data-to="instellingen:data"]`).evaluate(b => b.click());
  const knop = page.locator(`[data-act="reset"]`);
  await knop.click(); // eerste klik: alleen wapenen
  await expect(knop).toContainText("Klik nogmaals");
  await knop.click(); // tweede klik: daadwerkelijk herstellen
  await expect(page.locator("#toast")).toContainText("Voorbeelddata hersteld");

  await expect.poll(async () => (await (await request.get("/__test/blobs?c=wasroute")).json())
    .some(k => /^(token|route|status|msg|pod)\//.test(k))
  ).toBe(false);
});

// Gemeld: na "Voorbeelddata herstellen" stond de planning op een vaste datum uit het verleden
// (2026-10-29 voor het wasprofiel) in plaats van op vandaag. Fix: schuifVoorbeelddata()/
// eerstvolgendeWerkdag() in js/01-kern.js schuiven alle datums van de gegenereerde voorbeelddata op,
// zodat de eerste klusdag op vandaag (of de eerstvolgende werkdag) valt.
test("Voorbeelddata herstellen begint op vandaag, niet op een vaste datum uit het verleden", async ({ page, request }) => {
  await resetServer(request);
  await page.clock.setFixedTime(new Date("2026-12-14T09:00:00+01:00")); // een maandag
  await openApp(page, "2026-01-05");

  await page.locator(`[data-act=navto][data-to="instellingen:data"]`).evaluate(b => b.click());
  const knop = page.locator(`[data-act="reset"]`);
  await knop.click();
  await knop.click();
  await expect(page.locator("#toast")).toContainText("Voorbeelddata hersteld");

  await expect.poll(() => page.evaluate(() => S.date)).toBe("2026-12-14");
  await page.locator(`[data-act=navto][data-to="planning"]`).first().evaluate(b => b.click());
  await expect(page.locator(".blk.job").first()).toBeVisible();
});
