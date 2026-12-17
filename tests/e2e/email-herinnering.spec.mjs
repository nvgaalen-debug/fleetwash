// Herinneringsmail (Fase 2 van de e-mailmodule): aan/uit + uren instellen bij Instellingen, eigen
// sjabloon bij Sjablonen. Het versturen zelf gebeurt server-side door een timerfunctie
// (api/src/functions/reminders.mjs, zie tests/api/reminders.test.mjs) — dit test alleen de UI-kant.
import { test, expect } from "@playwright/test";
import { addDaysStr, seedState, resetServer, openApp } from "./support.mjs";

const DAG = addDaysStr(60);

test("Herinneringsmail: aan/uit, uren en eigen sjabloon opslaan bij Beheer > API koppelingen", async ({ page }) => {
  const state = seedState("moeilijk", DAG);
  await resetServer(page.request, state);
  await openApp(page, DAG);

  await page.evaluate(() => { S.tab = "instellingen"; S.setPage = "api"; render(); });
  const emailBox = page.locator('.apibox[data-apibox="email"]');
  await emailBox.locator("summary").click();

  // Instellingen: standaard uit, uren instelbaar.
  const toggle = emailBox.locator("#email_reminderOn");
  await expect(toggle).not.toBeChecked();
  await toggle.check();
  await emailBox.locator("#email_reminderHours").fill("48");
  await emailBox.locator('[data-act="emailreminderssave"]').click();
  await expect(page.locator("#toast")).toContainText("Herinneringsmail-instellingen opgeslagen");

  let saved = await page.evaluate(() => ({ on: D.settings.email.reminderEnabled, uren: D.settings.email.reminderHours }));
  expect(saved.on).toBe(true);
  expect(saved.uren).toBe(48);

  // Na opnieuw renderen staat de checkbox/waarde nog goed (niet teruggevallen op standaard).
  await page.evaluate(() => render());
  await expect(emailBox.locator("#email_reminderOn")).toBeChecked();
  await expect(emailBox.locator("#email_reminderHours")).toHaveValue("48");

  // Sjabloon staat op het tabje Sjablonen, naast (niet in plaats van) de bevestiging.
  await emailBox.locator('[data-act="emailsubtab"][data-v="sjablonen"]').click();
  await expect(emailBox.locator("#email_tpl_subject")).toBeVisible();

  // Standaardsjabloon (nog niet aangepast): zonder logo toont {header} de gekleurde balk met
  // bedrijfsnaam, zoals voorheen.
  await emailBox.locator('[data-act="emailremtplpreview"]').click();
  const defaultPreview = page.locator('.dlg', { hasText: 'Voorbeeld e-mail' });
  const defaultHeader = await defaultPreview.locator("div.small").evaluate((el) => el.innerHTML.split("Beste ")[0]);
  expect(defaultHeader).toMatch(/background:/);
  expect(defaultHeader).toContain("Mijn Wasroute");
  await defaultPreview.locator('[data-act="emailpreviewx"]').click();

  await emailBox.locator("#email_rem_subject").fill("Niet vergeten, {klant}!");
  await emailBox.locator("#email_rem_body").fill("<p>Tot zo, {klant}! Om {tijd} op {adres}.</p>");
  await emailBox.locator('[data-act="emailremtplsave"]').click();
  await expect(page.locator("#toast")).toContainText("Sjabloon opgeslagen");

  saved = await page.evaluate(() => D.emailTemplates.reminder);
  expect(saved.subject).toBe("Niet vergeten, {klant}!");
  expect(saved.body).toContain("{tijd}");

  // Voorbeeld van het herinneringssjabloon rendert de tokens, los van het bevestigingssjabloon.
  await emailBox.locator('[data-act="emailremtplpreview"]').click();
  const preview = page.locator('.dlg', { hasText: 'Voorbeeld e-mail' });
  await expect(preview).toBeVisible();
  await expect(preview).toContainText("Niet vergeten, J. Jansen!");
  await preview.locator('[data-act="emailpreviewx"]').click();

  // "Standaard herstellen": een eerder opgeslagen sjabloon staat vast met de HTML van toen (bijv.
  // vóór een latere verbetering aan de standaardtekst) — deze knop zet het weer terug. (confirm()
  // wordt standaard al geaccepteerd, zie offline() in support.mjs.)
  await emailBox.locator('[data-act="emailremtplreset"]').click();
  await expect(page.locator("#toast")).toContainText("Sjabloon teruggezet naar standaard");
  const afterReset = await page.evaluate(() => D.emailTemplates && D.emailTemplates.reminder);
  expect(afterReset).toBeFalsy();
  await expect(emailBox.locator("#email_rem_subject")).toHaveValue("Herinnering: uw afspraak op {datum}");
});

test("Bevestigde afspraak legt startISO en tijd vast in het e-maillog (voor de herinnering)", async ({ page }) => {
  const state = seedState("moeilijk", DAG);
  await resetServer(page.request, state);
  await openApp(page, DAG);

  const jobId = await page.evaluate((d) => D.jobs.find((j) => j.date === d)?.id, DAG);
  test.skip(!jobId, "geen klus op de testdatum in deze dataset");

  await page.evaluate(([id, d]) => {
    JOB[id].date = d;
    const info = jobPlanInfo(JOB[id]);
    window.__t = info.start;
  }, [jobId, DAG]);

  const rec = await page.evaluate(async ([id, d]) => {
    const nj = JOB[id], info = jobPlanInfo(nj);
    const timeLabel = info.start != null ? m2t(info.start) + "–" + m2t(info.start + jobDur(nj)) : "";
    return await emailBuildAndSend([id], d, timeLabel, "klant@voorbeeld.nl");
  }, [jobId, DAG]);

  expect(rec).toBeTruthy();
  expect(rec.tijd).toMatch(/^\d{2}:\d{2}–\d{2}:\d{2}$/);
  // lokale tijd kan net over middernacht UTC vallen: toegestaan is DAG zelf of de kalenderdag erna
  const nextDay = new Date(new Date(DAG + "T00:00:00Z").getTime() + 86400000).toISOString().slice(0, 10);
  expect([DAG, nextDay]).toContain(rec.startISO.slice(0, 10));
});
