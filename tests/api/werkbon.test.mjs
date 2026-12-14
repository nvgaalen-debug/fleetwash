// Test voor /api/werkbon: de werkbon van een gereed gemelde afspraak als PDF downloaden (zie
// api/src/functions/planning.mjs). Bevat klant-/opdrachtgegevens, uitgevoerde werkzaamheden,
// opmerkingen en de huidige ondertekening (of de reden waarom er niet ondertekend is).
// Draait met: npm run api
import { test } from "node:test";
import assert from "node:assert/strict";

process.env.AZURE_STORAGE_CONNECTION_STRING ||= "UseDevelopmentStorage=true";
process.env.APP_PASSWORD = "geheim";

const { ROUTES } = await import("../server/fakes/azure-functions.mjs");
const { resetBlobs } = await import("../server/fakes/storage-blob.mjs");
await import("../../api/src/functions/planning.mjs");
const route = (naam) => ROUTES.find((r) => r.name === `planning-${naam}`);

// pw: laat weg voor het juiste wachtwoord ("geheim"); geef expliciet "verkeerd" (of null) door om een
// 401 te testen. /melding zelf (medewerker-kant) heeft geen planner-wachtwoord nodig.
const req = (method, path, body, pw) => ({
  method,
  url: "http://localhost/api/" + path,
  headers: { get: (k) => (k.toLowerCase() === "x-app-password" ? (pw === undefined ? "geheim" : pw) : null) },
  json: async () => body,
});

const PNG_1PX = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
const IMG = `data:image/png;base64,${PNG_1PX}`;
const TOK = "tok00000000000000000";
const DATE = "2026-12-21";

async function publiceerRit() {
  await route("publiceer").handler(req("POST", "publiceer", {
    tokens: [{ token: TOK, wid: "w1", name: "Robin" }],
    days: [{
      date: DATE,
      routes: [{
        worker: { id: "w1" },
        visits: [{
          nr: 1, customer: "Dhr. Yilmaz", contact: "Serkan Yilmaz", phone: "030 271 44 10",
          address: "Rubenslaan 44", postcode: "3523 BK", city: "Utrecht",
          jobs: [{ id: "j1", plate: "WO-23027", vehicle: "Warmtepomp Daikin", type: "Storing verhelpen", duration: 40, window: "11:30–12:30", start: "11:30", end: "12:10", notes: "" }],
        }],
      }],
    }],
  }));
}

test.beforeEach(async () => { resetBlobs(); await publiceerRit(); });

test("vereist het planner-wachtwoord", async () => {
  const r = await route("werkbon").handler(req("GET", `werkbon?date=${DATE}&jobId=j1`, undefined, null));
  assert.equal(r.status, 401);
});

test("404 als de afspraak nog niet gereed gemeld is", async () => {
  const r = await route("werkbon").handler(req("GET", `werkbon?date=${DATE}&jobId=j1`));
  assert.equal(r.status, 404);
});

test("ondertekende afspraak: geeft een PDF met de handtekening", async () => {
  await route("melding").handler(req("POST", "melding", { t: TOK, date: DATE, jobId: "j1", st: "done", note: "Filter jaarlijks reinigen", signature: { name: "Serkan Yilmaz", img: IMG, tz: "Europe/Amsterdam" } }));
  const r = await route("werkbon").handler(req("GET", `werkbon?date=${DATE}&jobId=j1`));
  assert.equal(r.status, 200);
  assert.equal(r.headers["content-type"], "application/pdf");
  assert.match(r.headers["content-disposition"], /attachment; filename="Werkbon-WO-23027\.pdf"/);
  assert.ok(Buffer.isBuffer(r.body) && r.body.length > 0);
  assert.equal(r.body.subarray(0, 5).toString("latin1"), "%PDF-");
});

test("niet-ondertekende afspraak (reden): geeft ook een PDF, zonder handtekeningbeeld", async () => {
  await route("melding").handler(req("POST", "melding", { t: TOK, date: DATE, jobId: "j1", st: "done", skipHandtekening: true, reason: "Klant niet aanwezig" }));
  const r = await route("werkbon").handler(req("GET", `werkbon?date=${DATE}&jobId=j1`));
  assert.equal(r.status, 200);
  assert.equal(r.headers["content-type"], "application/pdf");
  assert.equal(r.body.subarray(0, 5).toString("latin1"), "%PDF-");
});

test("ongeldige datum of afspraak-id: 400", async () => {
  const r1 = await route("werkbon").handler(req("GET", `werkbon?date=geen-datum&jobId=j1`));
  assert.equal(r1.status, 400);
  const r2 = await route("werkbon").handler(req("GET", `werkbon?date=${DATE}&jobId=`));
  assert.equal(r2.status, 400);
});

test("alleen GET is toegestaan", async () => {
  const r = await route("werkbon").handler(req("POST", `werkbon?date=${DATE}&jobId=j1`, {}));
  assert.equal(r.status, 405);
});
