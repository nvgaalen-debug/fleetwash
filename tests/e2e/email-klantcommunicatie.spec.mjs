// Fase 1 van de e-mailmodule: instellingen/sjabloon opslaan, voorbeeld bekijken, en versturen vanuit
// de opdrachtdetails (openVisit()). De gedeelde testserver heeft geen EMAIL_PROVIDER ingesteld, dus
// een verzendpoging mislukt hier altijd met een duidelijke melding — dat is precies wat deze test
// controleert (de UI-koppeling, niet een echte providerverbinding; die zit in tests/api/email.test.mjs).
import { test, expect } from "@playwright/test";
import { addDaysStr, seedState, resetServer, openApp } from "./support.mjs";

const DAG = addDaysStr(60);

test("E-mailinstellingen en sjabloon opslaan bij Beheer > API koppelingen", async ({ page }) => {
  const state = seedState("moeilijk", DAG);
  await resetServer(page.request, state);
  await openApp(page, DAG);

  await page.evaluate(() => { S.tab = "instellingen"; S.setPage = "api"; render(); });
  const emailBox = page.locator('.apibox[data-apibox="email"]');
  await emailBox.locator("summary").click();

  // De lange uitleg over Graph/SMTP staat achter een info-knop, niet standaard in beeld.
  const info = emailBox.locator("#email_info");
  await expect(info).toBeHidden();
  await emailBox.locator('[data-act="emailinfo"]').click();
  await expect(info).toContainText("Microsoft Graph");
  await emailBox.locator('[data-act="emailinfo"]').click();
  await expect(info).toBeHidden();

  await emailBox.locator("#email_from").fill("planning@voorbeeld.nl");
  await emailBox.locator("#email_fromName").fill("Voorbeeldbedrijf");
  await emailBox.locator('[data-act="emailsave"]').click();
  await expect(page.locator("#toast")).toContainText("E-mailinstellingen opgeslagen");

  // Sjablonen staan op een apart tabje.
  await emailBox.locator('[data-act="emailsubtab"][data-v="sjablonen"]').click();
  await emailBox.locator("#email_tpl_subject").fill("Afspraak op {datum}");
  await emailBox.locator("#email_tpl_body").fill('<p>Hallo {klant}, dit is <b>belangrijk</b>.</p>');
  await emailBox.locator('[data-act="emailtplsave"]').click();
  await expect(page.locator("#toast")).toContainText("Sjabloon opgeslagen");

  const saved = await page.evaluate(() => ({ from: D.settings.email.from, subject: D.emailTemplates.confirmation.subject }));
  expect(saved.from).toBe("planning@voorbeeld.nl");
  expect(saved.subject).toBe("Afspraak op {datum}");

  // Voorbeeld moet de HTML echt renderen (vet woord als element), niet als kale tags tonen.
  await emailBox.locator('[data-act="emailtplpreview"]').click();
  const preview = page.locator('.dlg', { hasText: 'Voorbeeld e-mail' });
  await expect(preview).toBeVisible();
  await expect(preview.locator('b', { hasText: 'belangrijk' })).toBeVisible();
  await expect(preview).not.toContainText("<b>");
  await preview.locator('[data-act="emailpreviewx"]').click();
});

test("Klantcommunicatie in de opdrachtdetails: voorbeeld toont ingevulde tokens, versturen zonder provider geeft duidelijke fout en wordt gelogd", async ({ page }) => {
  const state = seedState("moeilijk", DAG);
  await resetServer(page.request, state);
  await openApp(page, DAG);

  const { wid, lid, to } = await page.evaluate(d => {
    const P = D.plans[d];
    const wid = Object.keys(P.routes).find(w => P.routes[w].length);
    const ids = P.routes[wid];
    const j0 = JOB[ids[0]], l = LOC[j0.locationId], cu = CUS[l.customerId];
    return { wid, lid: l.id, to: cu.email || "" };
  }, DAG);
  expect(wid).toBeTruthy();

  await page.evaluate(([w, l]) => openVisit(w, l), [wid, lid]);
  const comm = page.locator(".dlg").filter({ hasText: "Klantcommunicatie" });
  await expect(comm).toBeVisible();
  await expect(page.locator("#comm_to")).toHaveValue(to);

  await page.locator('[data-act="emailpreview"]').click();
  const preview = page.locator('.dlg', { hasText: 'Voorbeeld e-mail' });
  await expect(preview).toBeVisible();
  await expect(preview).not.toContainText("{datum}");
  await expect(preview).not.toContainText("{adres}");
  await expect(preview).not.toContainText("<b>");
  await preview.locator('[data-act="emailpreviewx"]').click();

  await page.locator("#comm_to").fill("klant@voorbeeld.nl");
  await page.locator('[data-act="emailsend"]').click();
  await expect(page.locator("#toast")).toContainText("Versturen mislukt");

  const log = await page.evaluate(() => D.emailLog[D.emailLog.length - 1]);
  expect(log.status).toBe("failed");
  expect(log.to).toBe("klant@voorbeeld.nl");
  await expect(page.locator(".dlg .chip.bad")).toContainText("Mislukt");
});
