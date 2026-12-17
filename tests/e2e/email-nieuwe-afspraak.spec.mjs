// Bij het aanmaken van een nieuwe afspraak kan meteen een bevestiging per e-mail ingevuld worden
// (editJob() in js/04-weergave-beheer.js, emailConfirmNewJob() in js/05c-email.js). De gedeelde
// testserver heeft geen EMAIL_PROVIDER ingesteld, dus het versturen zelf mislukt altijd hier — dat
// is precies wat deze test controleert: de afspraak wordt wél aangemaakt, en er komt een duidelijke
// foutmelding plus een gelogde mislukte verzendpoging (zichtbaar bij Klantcommunicatie).
import { test, expect } from "@playwright/test";
import { addDaysStr, seedState, resetServer, openApp } from "./support.mjs";

const DAG = addDaysStr(60);

test("Nieuwe afspraak: e-mailadres is voorgesteld, afspraak wordt aangemaakt en een bevestiging geprobeerd", async ({ page }) => {
  const state = seedState("moeilijk", DAG);
  await resetServer(page.request, state);
  await openApp(page, DAG);

  // De testfixtures geven klanten geen e-mailadres; zet er een op de eerste klant zodat de
  // voorgestelde waarde in het nieuwe-afspraak-formulier te controleren is.
  const firstCustomerEmail = await page.evaluate(() => {
    const l = D.locations[0], c = CUS[l.customerId];
    c.email = "klant@test.nl";
    save();
    return c.email;
  });

  await page.evaluate(() => { S.tab = "opdrachten"; render(); });
  await page.locator('[data-act="newjob"]').click();
  await expect(page.locator(".dlg h3")).toHaveText("Nieuwe opdracht");

  // Het e-mailveld staat alleen bij een NIEUWE afspraak, voorgesteld met het klant-e-mailadres.
  const emailField = page.locator("#f__emailTo");
  await expect(emailField).toBeVisible();
  await expect(emailField).toHaveValue(firstCustomerEmail);

  await page.locator("#f_plate").fill("XX-999-Z");
  await page.locator('button[type="submit"]').click();

  // Twee toasts na elkaar: eerst "ingepland" bij het opslaan, meteen gevolgd door de (hier altijd
  // mislukkende, want geen EMAIL_PROVIDER op de testserver) uitkomst van de verzendpoging.
  await expect(page.locator("#toast")).toContainText("bevestiging versturen is mislukt");

  const result = await page.evaluate(() => {
    const nj = D.jobs.find(j => j.plate === "XX-999-Z");
    return { found: !!nj, hasEmailToField: nj ? ("_emailTo" in nj) : null, id: nj && nj.id };
  });
  // De afspraak zelf mag het tijdelijke e-mailveld niet als eigen property meedragen.
  expect(result.found).toBe(true);
  expect(result.hasEmailToField).toBe(false);

  // Versturen mislukt op de testserver (geen EMAIL_PROVIDER) — maar wel netjes gelogd en gemeld.
  await expect.poll(async () => page.evaluate(() => D.emailLog.length)).toBeGreaterThan(0);
  const log = await page.evaluate(id => D.emailLog.find(x => x.jobIds.includes(id)), result.id);
  expect(log).toBeTruthy();
  expect(log.status).toBe("failed");
});

test("Nieuwe afspraak zonder e-mailadres: geen verzendpoging", async ({ page }) => {
  const state = seedState("moeilijk", DAG);
  await resetServer(page.request, state);
  await openApp(page, DAG);

  await page.evaluate(() => { S.tab = "opdrachten"; render(); });
  await page.locator('[data-act="newjob"]').click();
  await page.locator("#f__emailTo").fill("");
  await page.locator("#f_plate").fill("XX-888-Z");
  await page.locator('button[type="submit"]').click();
  await expect(page.locator("#toast")).toContainText("Opdracht toegevoegd en ingepland.");

  const n = await page.evaluate(() => (D.emailLog || []).length);
  expect(n).toBe(0);
});

test("Bestaande opdracht bewerken toont geen e-mailveld (dat zit al bij Klantcommunicatie)", async ({ page }) => {
  const state = seedState("moeilijk", DAG);
  await resetServer(page.request, state);
  await openApp(page, DAG);

  const id = await page.evaluate(() => D.jobs[0].id);
  await page.evaluate(id => editJob(id), id);
  await expect(page.locator("#f__emailTo")).toHaveCount(0);
});
