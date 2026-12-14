// Test voor de herinneringsmail-timerfunctie (api/src/functions/reminders.mjs): aan/uit-instelling,
// het aantal uren van tevoren, geen dubbele verzending, en dat alleen al-bevestigde afspraken (met
// startISO) in aanmerking komen. Draait met: npm run api
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";

process.env.AZURE_STORAGE_CONNECTION_STRING ||= "UseDevelopmentStorage=true";
delete process.env.APP_PASSWORD;
process.env.EMAIL_PROVIDER = "smtp";
process.env.SMTP_HOST = "smtp.test"; process.env.SMTP_USER = "u"; process.env.SMTP_PASS = "p";

const { resetTables } = await import("../server/fakes/data-tables.mjs");
const { resetSmtp, smtpCalls, smtpThrowNext } = await import("../server/fakes/nodemailer.mjs");
await import("../../api/src/functions/email.mjs");
const { updateState, readState } = await import("../../api/src/functions/state.mjs");
const { TIMERS } = await import("../server/fakes/azure-functions.mjs");
await import("../../api/src/functions/reminders.mjs");

const run = TIMERS.find((t) => t.name === "email-reminders").handler;

beforeEach(() => { resetTables(); resetSmtp(); });
afterEach(() => { resetTables(); resetSmtp(); });

function basisData({ reminderEnabled = true, reminderHours = 24, startISO, type = "confirmation", status = "sent" } = {}) {
  return {
    settings: { profiel: "wassen", email: { reminderEnabled, reminderHours, from: "info@test.nl" } },
    jobs: [{ id: "j1", locationId: "l1" }],
    locations: [{ id: "l1", customerId: "c1", address: "Kerkstraat 1", postcode: "1234AB", city: "Dorp" }],
    customers: [{ id: "c1", name: "Jansen" }],
    emailLog: [{ id: "e1", jobKey: "j1", jobIds: ["j1"], date: "2026-12-20", to: "klant@voorbeeld.nl", type, status, subject: "Bevestiging", sentAt: Date.now(), tijd: "10:00–11:00", startISO },],
  };
}

test("stuurt een herinnering als de afspraak binnen de ingestelde uren begint", async () => {
  const startISO = new Date(Date.now() + 2 * 3600000).toISOString(); // over 2 uur
  await updateState(() => basisData({ reminderHours: 24, startISO }));
  await run(null, { log: () => {} });
  const { data } = await readState();
  const rem = data.emailLog.find((x) => x.type === "reminder");
  assert.ok(rem, "er had een herinnering gelogd moeten zijn");
  assert.equal(rem.status, "sent");
  assert.equal(rem.to, "klant@voorbeeld.nl");
  assert.equal(smtpCalls().length, 1);
  assert.match(smtpCalls()[0].msg.subject || "", /Herinnering/i);
});

test("stuurt niets als de instelling uit staat", async () => {
  const startISO = new Date(Date.now() + 2 * 3600000).toISOString();
  await updateState(() => basisData({ reminderEnabled: false, startISO }));
  await run(null, { log: () => {} });
  const { data } = await readState();
  assert.equal((data.emailLog || []).filter((x) => x.type === "reminder").length, 0);
  assert.equal(smtpCalls().length, 0);
});

test("stuurt niets als de afspraak nog buiten het ingestelde aantal uren ligt", async () => {
  const startISO = new Date(Date.now() + 48 * 3600000).toISOString(); // pas over 48 uur
  await updateState(() => basisData({ reminderHours: 24, startISO }));
  await run(null, { log: () => {} });
  const { data } = await readState();
  assert.equal((data.emailLog || []).filter((x) => x.type === "reminder").length, 0);
  assert.equal(smtpCalls().length, 0);
});

test("stuurt niets als de afspraak al begonnen/voorbij is", async () => {
  const startISO = new Date(Date.now() - 3600000).toISOString(); // 1 uur geleden
  await updateState(() => basisData({ reminderHours: 24, startISO }));
  await run(null, { log: () => {} });
  const { data } = await readState();
  assert.equal((data.emailLog || []).filter((x) => x.type === "reminder").length, 0);
});

test("geen dubbele herinnering bij een tweede run", async () => {
  const startISO = new Date(Date.now() + 2 * 3600000).toISOString();
  await updateState(() => basisData({ reminderHours: 24, startISO }));
  await run(null, { log: () => {} });
  await run(null, { log: () => {} });
  const { data } = await readState();
  assert.equal(data.emailLog.filter((x) => x.type === "reminder").length, 1);
  assert.equal(smtpCalls().length, 1);
});

test("geen herinnering zonder eerdere (succesvolle) bevestiging", async () => {
  const startISO = new Date(Date.now() + 2 * 3600000).toISOString();
  await updateState(() => basisData({ reminderHours: 24, startISO, status: "failed" }));
  await run(null, { log: () => {} });
  const { data } = await readState();
  assert.equal((data.emailLog || []).filter((x) => x.type === "reminder").length, 0);
});

test("respecteert een eigen sjabloon (D.emailTemplates.reminder)", async () => {
  const startISO = new Date(Date.now() + 2 * 3600000).toISOString();
  await updateState(() => ({ ...basisData({ reminderHours: 24, startISO }), emailTemplates: { reminder: { subject: "Niet vergeten, {klant}!", body: "<p>Tot {tijd}, {klant}</p>" } } }));
  await run(null, { log: () => {} });
  const call = smtpCalls()[0];
  assert.equal(call.msg.subject, "Niet vergeten, Jansen!");
  assert.match(call.msg.html || call.msg.text || "", /Jansen/);
});

test("mislukte verzending wordt als 'failed' gelogd, geen crash", async () => {
  const startISO = new Date(Date.now() + 2 * 3600000).toISOString();
  await updateState(() => basisData({ reminderHours: 24, startISO }));
  smtpThrowNext(new Error("SMTP weg"));
  await run(null, { log: () => {} });
  const { data } = await readState();
  const rem = data.emailLog.find((x) => x.type === "reminder");
  assert.ok(rem);
  assert.equal(rem.status, "failed");
});
