// Logo bij Beheer > API koppelingen > E-mail > Instellingen: uploaden, zien verschijnen in het
// standaardsjabloon (naast de bedrijfsnaam), publiek (ongeauthenticeerd) ophalen zoals een
// e-mailclient dat zou doen, en weer verwijderen.
import { test, expect } from "@playwright/test";
import { addDaysStr, seedState, resetServer, openApp } from "./support.mjs";

const DAG = addDaysStr(60);
// Kleinste geldige PNG (1x1 transparante pixel).
const PIXEL_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
  "base64"
);

test("logo uploaden verschijnt in instellingen en in het sjabloon-voorbeeld, en is publiek ophaalbaar", async ({ page }) => {
  const state = seedState("moeilijk", DAG);
  await resetServer(page.request, state);
  await openApp(page, DAG);

  await page.evaluate(() => { S.tab = "instellingen"; S.setPage = "api"; render(); });
  const emailBox = page.locator('.apibox[data-apibox="email"]');
  await emailBox.locator("summary").click();
  await expect(emailBox.getByText("Geen logo ingesteld")).toBeVisible();

  const [chooser] = await Promise.all([
    page.waitForEvent("filechooser"),
    emailBox.locator('[data-act="emaillogoupload"]').click(),
  ]);
  await chooser.setFiles({ name: "logo.png", mimeType: "image/png", buffer: PIXEL_PNG });
  await expect(page.locator("#toast")).toContainText("Logo opgeslagen.");

  // Preview in de instellingen zelf.
  const preview = emailBox.locator("img");
  await expect(preview).toBeVisible();
  const src = await preview.getAttribute("src");
  expect(src).toContain("/api/logo");

  // Publiek en zonder wachtwoord ophaalbaar — precies zoals een e-mailclient dat zou doen.
  const direct = await page.request.get(src, { headers: {} });
  expect(direct.ok()).toBe(true);
  expect(direct.headers()["content-type"]).toBe("image/png");

  // Het standaardsjabloon toont, zodra er een logo is, alleen het logo bovenaan — niet meer de
  // gekleurde balk met de bedrijfsnaam ernaast (dat zou met een eigen logo al snel dubbelop zijn).
  await emailBox.locator('[data-act="emailsubtab"][data-v="sjablonen"]').click();
  await emailBox.locator('[data-act="emailtplpreview"]').click();
  const tplPreview = page.locator('.dlg', { hasText: 'Voorbeeld e-mail' });
  await expect(tplPreview.locator("img")).toHaveCount(1);
  const headerHtml = await tplPreview.locator("div.small").evaluate((el) => el.innerHTML.split("Beste ")[0]);
  expect(headerHtml).not.toMatch(/font-weight:bold/); // geen gekleurde balk-met-tekst-stijl
  expect(headerHtml).toMatch(/background:#ffffff/); // witte, afgeronde kop i.p.v. geen achtergrond
  expect(headerHtml).not.toContain("Mijn Wasroute");
  await tplPreview.locator('[data-act="emailpreviewx"]').click();

  // Weer verwijderen.
  await emailBox.locator('[data-act="emailsubtab"][data-v="instellingen"]').click();
  await emailBox.locator('[data-act="emaillogoremove"]').click();
  await expect(page.locator("#toast")).toContainText("Logo verwijderd.");
  await expect(emailBox.getByText("Geen logo ingesteld")).toBeVisible();
  await expect((await page.request.get("/api/logo")).status()).toBe(404);
});
