import { test, expect } from "@playwright/test";

// De hulp-chat (zie js/09-help-chat.js) is alleen op de planner-pagina (index.html) geladen, niet in
// de medewerker-app. Hij hergebruikt de bestaande serverfunctie /api/ai-advies, dus zonder
// ANTHROPIC_API_KEY in de testomgeving verwachten we de nette foutmelding daarvan - dat bewijst
// dat de knop, het paneel en de verzend-/foutafhandeling end-to-end werken.

test("de hulp-chat opent, stuurt een vraag en toont een reactie", async ({ page }) => {
  await page.goto("/");
  await page.waitForSelector("#helpFab");

  // Gesloten bij het laden
  await expect(page.locator("#helpPanel")).toBeHidden();

  await page.click("#helpFab");
  await expect(page.locator("#helpPanel")).toBeVisible();
  await expect(page.locator(".hc-msg.bot").first()).toContainText("Stel gerust een vraag");

  await page.fill("#hcInput", "Hoe zet ik een afspraak vast?");
  await page.click('#hcForm button');
  await expect(page.locator(".hc-msg.user")).toContainText("Hoe zet ik een afspraak vast?");
  // Geen sleutel in de testomgeving -> de server geeft een foutmelding terug, netjes getoond.
  await expect(page.locator(".hc-msg.err")).toBeVisible({ timeout: 10000 });
  // Veld en knop weer bruikbaar na het antwoord.
  await expect(page.locator("#hcInput")).toBeEnabled();

  await page.click("#hcClose");
  await expect(page.locator("#helpPanel")).toBeHidden();
});
