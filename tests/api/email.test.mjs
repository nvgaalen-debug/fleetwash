// Test voor api/src/functions/email.mjs: providerkeuze (Microsoft Graph vs. SMTP), validatie en
// duidelijke foutmeldingen bij ontbrekende instellingen. Draait met de Azure-nepmodules (zoals de
// testserver) en een nep-nodemailer (tests/server/fakes/nodemailer.mjs), dus geen echte
// netwerkverbindingen; Microsoft Graph wordt met een nagebootste fetch getest.
import { test, before, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";

delete process.env.APP_PASSWORD;
delete process.env.EMAIL_PROVIDER;
delete process.env.GRAPH_TENANT_ID;
delete process.env.GRAPH_CLIENT_ID;
delete process.env.GRAPH_CLIENT_SECRET;
delete process.env.GRAPH_SENDER;
delete process.env.SMTP_HOST;
delete process.env.SMTP_USER;
delete process.env.SMTP_PASS;

const { ROUTES } = await import("../server/fakes/azure-functions.mjs");
const { resetSmtp, smtpCalls, smtpThrowNext } = await import("../server/fakes/nodemailer.mjs");
await import("../../api/src/functions/email.mjs");
const handler = ROUTES.find(r => r.name === "email").handler;

const body = { to: "klant@voorbeeld.nl", subject: "Bevestiging", text: "Hallo" };
const req = (b = body, headers = {}) => ({ method: "POST", headers: { get: (k) => headers[k.toLowerCase()] ?? null }, json: async () => b });

let origFetch;
before(() => { origFetch = global.fetch; });
beforeEach(() => { resetSmtp(); });
afterEach(() => { global.fetch = origFetch; });

test("geen EMAIL_PROVIDER ingesteld: duidelijke foutmelding, geen crash", async () => {
  const r = await handler(req());
  assert.equal(r.status, 500);
  assert.match(r.jsonBody.error, /EMAIL_PROVIDER/);
});

test("ongeldig e-mailadres: 400, geen poging tot versturen", async () => {
  process.env.EMAIL_PROVIDER = "smtp";
  process.env.SMTP_HOST = "smtp.test"; process.env.SMTP_USER = "u"; process.env.SMTP_PASS = "p";
  const r = await handler(req({ ...body, to: "niet-een-email" }));
  assert.equal(r.status, 400);
  assert.equal(smtpCalls().length, 0);
});

test("SMTP: zonder SMTP_HOST/USER/PASS een nette foutmelding (502), geen crash", async () => {
  process.env.EMAIL_PROVIDER = "smtp";
  delete process.env.SMTP_HOST; delete process.env.SMTP_USER; delete process.env.SMTP_PASS;
  const r = await handler(req());
  assert.equal(r.status, 502);
  assert.match(r.jsonBody.error, /SMTP_HOST/);
});

test("SMTP: volledig ingesteld, verstuurt via nodemailer en meldt Sent", async () => {
  process.env.EMAIL_PROVIDER = "smtp";
  process.env.SMTP_HOST = "smtp.test"; process.env.SMTP_USER = "planner@klant.nl"; process.env.SMTP_PASS = "geheim";
  const r = await handler(req());
  assert.equal(r.status, 200);
  assert.equal(r.jsonBody.status, "Sent");
  assert.equal(r.jsonBody.provider, "smtp");
  assert.equal(smtpCalls().length, 1);
  assert.equal(smtpCalls()[0].msg.to, "klant@voorbeeld.nl");
});

test("SMTP: nodemailer geeft een fout, die komt netjes terug als Failed", async () => {
  process.env.EMAIL_PROVIDER = "smtp";
  process.env.SMTP_HOST = "smtp.test"; process.env.SMTP_USER = "u"; process.env.SMTP_PASS = "p";
  smtpThrowNext(new Error("Verbinding geweigerd"));
  const r = await handler(req());
  assert.equal(r.status, 502);
  assert.equal(r.jsonBody.status, "Failed");
  assert.match(r.jsonBody.error, /Verbinding geweigerd/);
});

test("Graph: zonder GRAPH_* instellingen een nette foutmelding (502), geen crash", async () => {
  process.env.EMAIL_PROVIDER = "graph";
  delete process.env.GRAPH_TENANT_ID; delete process.env.GRAPH_CLIENT_ID; delete process.env.GRAPH_CLIENT_SECRET; delete process.env.GRAPH_SENDER;
  const r = await handler(req());
  assert.equal(r.status, 502);
  assert.match(r.jsonBody.error, /GRAPH_TENANT_ID/);
});

test("Graph: volledig ingesteld, haalt een token op en verstuurt via Graph (202)", async () => {
  process.env.EMAIL_PROVIDER = "graph";
  process.env.GRAPH_TENANT_ID = "tenant1"; process.env.GRAPH_CLIENT_ID = "client1"; process.env.GRAPH_CLIENT_SECRET = "secret1"; process.env.GRAPH_SENDER = "planning@klant.nl";
  const calls = [];
  global.fetch = async (url) => {
    calls.push(String(url));
    if (String(url).includes("login.microsoftonline.com")) return { ok: true, status: 200, json: async () => ({ access_token: "tok123" }) };
    if (String(url).includes("graph.microsoft.com")) return { status: 202, json: async () => ({}) };
    throw new Error("onverwacht verzoek: " + url);
  };
  const r = await handler(req());
  assert.equal(r.status, 200);
  assert.equal(r.jsonBody.status, "Sent");
  assert.equal(r.jsonBody.provider, "graph");
  assert.ok(calls[0].includes("tenant1"));
  assert.ok(calls[1].includes(encodeURIComponent("planning@klant.nl")));
});

test("Graph: token ophalen mislukt, nette foutmelding (geen crash)", async () => {
  process.env.EMAIL_PROVIDER = "graph";
  process.env.GRAPH_TENANT_ID = "tenant1"; process.env.GRAPH_CLIENT_ID = "client1"; process.env.GRAPH_CLIENT_SECRET = "fout"; process.env.GRAPH_SENDER = "planning@klant.nl";
  global.fetch = async () => ({ ok: false, status: 401, json: async () => ({ error_description: "Ongeldige client secret" }) });
  const r = await handler(req());
  assert.equal(r.status, 502);
  assert.match(r.jsonBody.error, /Ongeldige client secret/);
});

test("wachtwoord vereist (APP_PASSWORD) en fout wachtwoord: 401, geen verzendpoging", async () => {
  process.env.APP_PASSWORD = "geheim123";
  process.env.EMAIL_PROVIDER = "smtp";
  process.env.SMTP_HOST = "smtp.test"; process.env.SMTP_USER = "u"; process.env.SMTP_PASS = "p";
  const r = await handler(req(body, { "x-app-password": "verkeerd" }));
  assert.equal(r.status, 401);
  assert.equal(smtpCalls().length, 0);
  delete process.env.APP_PASSWORD;
});
