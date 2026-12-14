// Test voor de verplichte klanthandtekening bij "gereed melden" (POST /api/melding met st:"done").
// Belangrijkste eisen (zie api/src/functions/planning.mjs en medewerker.html):
//  - zonder geldige handtekening (naam + PNG-afbeelding) wordt "done" geweigerd (400), "issue"/"open" niet;
//  - de akkoordtekst wordt door de SERVER vastgelegd (niet overgenomen van de client), zodat die niet
//    via de client te wijzigen is;
//  - er wordt een bevroren momentopname ("versie") van de afspraak opgeslagen zoals die ten tijde van
//    ondertekenen gepubliceerd stond, zodat een latere wijziging van de opdracht de ondertekende versie
//    niet aanpast.
// Draait met: npm run api
import { test } from "node:test";
import assert from "node:assert/strict";

process.env.AZURE_STORAGE_CONNECTION_STRING ||= "UseDevelopmentStorage=true";
delete process.env.APP_PASSWORD;

const { ROUTES } = await import("../server/fakes/azure-functions.mjs");
const { resetBlobs } = await import("../server/fakes/storage-blob.mjs");
await import("../../api/src/functions/planning.mjs");
const route = (naam) => ROUTES.find((r) => r.name === `planning-${naam}`);

const req = (method, path, body) => ({
  method,
  url: "http://localhost/api/" + path,
  headers: { get: () => null },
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
          nr: 1, customer: "Waterschap Oost", address: "Leeghwaterlaan 3", postcode: "7200 AB", city: "Zutphen",
          jobs: [{ id: "j1", plate: "S0000018", vehicle: "", type: "Nieuwe installatie", duration: 90, window: "08:30–10:00", start: "09:00", end: "10:30", notes: "Let op hoogspanningskast" }],
        }],
      }],
    }],
  }));
}

test.beforeEach(async () => { resetBlobs(); await publiceerRit(); });

test("gereed melden zonder handtekening wordt geweigerd (400)", async () => {
  const r = await route("melding").handler(req("POST", "melding", { t: TOK, date: DATE, jobId: "j1", st: "done" }));
  assert.equal(r.status, 400);
  assert.ok(r.jsonBody.error);
});

test("gereed melden met handtekening zonder naam wordt geweigerd (400)", async () => {
  const r = await route("melding").handler(req("POST", "melding", { t: TOK, date: DATE, jobId: "j1", st: "done", signature: { img: IMG } }));
  assert.equal(r.status, 400);
});

test("gereed melden met naam maar zonder (geldige) afbeelding wordt geweigerd (400)", async () => {
  const r = await route("melding").handler(req("POST", "melding", { t: TOK, date: DATE, jobId: "j1", st: "done", signature: { name: "J. de Vries", img: "niet-een-plaatje" } }));
  assert.equal(r.status, 400);
});

test("probleem melden (issue) vereist geen handtekening", async () => {
  const r = await route("melding").handler(req("POST", "melding", { t: TOK, date: DATE, jobId: "j1", st: "issue", reason: "Auto niet aanwezig" }));
  assert.equal(r.status, 200);
});

test("ongedaan maken (open) vereist geen handtekening", async () => {
  await route("melding").handler(req("POST", "melding", { t: TOK, date: DATE, jobId: "j1", st: "done", signature: { name: "J. de Vries", img: IMG } }));
  const r = await route("melding").handler(req("POST", "melding", { t: TOK, date: DATE, jobId: "j1", st: "open" }));
  assert.equal(r.status, 200);
});

test("geldige handtekening: opgeslagen met vaste akkoordtekst (niet die van de client) en bevroren versie-snapshot", async () => {
  const r = await route("melding").handler(req("POST", "melding", {
    t: TOK, date: DATE, jobId: "j1", st: "done",
    signature: { name: "J. de Vries", img: IMG, tz: "Europe/Amsterdam", tekst: "ik verzin maar wat" },
  }));
  assert.equal(r.status, 200);

  process.env.APP_PASSWORD = "";
  const statusResp = await route("status").handler(req("GET", `status?date=${DATE}`));
  const sig = statusResp.jsonBody.status.j1.signature;
  assert.ok(sig, "geen signature in de opgeslagen melding");
  assert.equal(sig.naam, "J. de Vries");
  assert.equal(sig.tz, "Europe/Amsterdam");
  assert.equal(sig.werkbon, "S0000018");
  assert.equal(sig.opdrachtId, "j1");
  assert.equal(sig.img, IMG);
  // De tekst van de client wordt genegeerd; de server legt zijn eigen, vaste akkoordtekst vast.
  assert.notEqual(sig.tekst, "ik verzin maar wat");
  assert.match(sig.tekst, /bevestig ik dat de op deze werkbon vermelde werkzaamheden/);
  // Bevroren snapshot van de afspraak zoals gepubliceerd.
  assert.equal(sig.versie.plate, "S0000018");
  assert.equal(sig.versie.type, "Nieuwe installatie");
  assert.equal(sig.versie.window, "08:30–10:00");
  assert.equal(sig.versie.customer, "Waterschap Oost");
  assert.equal(sig.versie.notes, "Let op hoogspanningskast");
});

test("gereed melden zonder handtekening: ongeldige reden wordt geweigerd (400)", async () => {
  const r = await route("melding").handler(req("POST", "melding", { t: TOK, date: DATE, jobId: "j1", st: "done", skipHandtekening: true, reason: "Ik had geen zin" }));
  assert.equal(r.status, 400);
});

test("gereed melden zonder handtekening met reden 'Anders' vereist een toelichting (400 zonder note)", async () => {
  const r = await route("melding").handler(req("POST", "melding", { t: TOK, date: DATE, jobId: "j1", st: "done", skipHandtekening: true, reason: "Anders" }));
  assert.equal(r.status, 400);
  const ok = await route("melding").handler(req("POST", "melding", { t: TOK, date: DATE, jobId: "j1", st: "done", skipHandtekening: true, reason: "Anders", note: "Kast op slot, niemand aanwezig" }));
  assert.equal(ok.status, 200);
});

test("gereed melden zonder handtekening: geldige reden wordt opgeslagen met ondertekend:false en geen signature", async () => {
  const r = await route("melding").handler(req("POST", "melding", { t: TOK, date: DATE, jobId: "j1", st: "done", skipHandtekening: true, reason: "Klant niet aanwezig" }));
  assert.equal(r.status, 200);
  process.env.APP_PASSWORD = "";
  const statusResp = await route("status").handler(req("GET", `status?date=${DATE}`));
  const s = statusResp.jsonBody.status.j1;
  assert.equal(s.st, "done");
  assert.equal(s.ondertekend, false);
  assert.equal(s.reason, "Klant niet aanwezig");
  assert.equal(s.signature, undefined);
});

test("notitie bijwerken op een al gereed gemelde (ondertekende) afspraak laat de handtekening en 'ondertekend' ongemoeid", async () => {
  await route("melding").handler(req("POST", "melding", { t: TOK, date: DATE, jobId: "j1", st: "done", signature: { name: "J. de Vries", img: IMG } }));
  const r = await route("melding").handler(req("POST", "melding", { t: TOK, date: DATE, jobId: "j1", st: "done", noteOnly: true, note: "Achteraf: klant tevreden" }));
  assert.equal(r.status, 200);
  process.env.APP_PASSWORD = "";
  const s = (await route("status").handler(req("GET", `status?date=${DATE}`))).jsonBody.status.j1;
  assert.equal(s.ondertekend, true);
  assert.equal(s.signature.naam, "J. de Vries");
  assert.equal(s.note, "Achteraf: klant tevreden");
});

test("notitie bijwerken op een al gereed gemelde, NIET ondertekende afspraak laat de reden ongemoeid", async () => {
  await route("melding").handler(req("POST", "melding", { t: TOK, date: DATE, jobId: "j1", st: "done", skipHandtekening: true, reason: "Klant weigert te tekenen" }));
  await route("melding").handler(req("POST", "melding", { t: TOK, date: DATE, jobId: "j1", st: "done", noteOnly: true, note: "Telefonisch nagebeld" }));
  process.env.APP_PASSWORD = "";
  const s = (await route("status").handler(req("GET", `status?date=${DATE}`))).jsonBody.status.j1;
  assert.equal(s.ondertekend, false);
  assert.equal(s.reason, "Klant weigert te tekenen");
  assert.equal(s.note, "Telefonisch nagebeld");
});

test("elke ondertekening krijgt een eigen, blijvend bewaard ID: eerdere ondertekeningen blijven terug te vinden na opnieuw ondertekenen", async () => {
  process.env.APP_PASSWORD = "";
  await route("melding").handler(req("POST", "melding", { t: TOK, date: DATE, jobId: "j1", st: "done", signature: { name: "Eerste Klant", img: IMG } }));
  const lijst1 = await route("handtekening").handler(req("GET", `handtekening?date=${DATE}&jobId=j1&lijst=1`));
  assert.equal(lijst1.jsonBody.items.length, 1);
  const eersteId = lijst1.jsonBody.items[0].id;
  assert.ok(eersteId);

  // Medewerker maakt ongedaan en meldt opnieuw gereed, nu met een andere ondertekenaar.
  await route("melding").handler(req("POST", "melding", { t: TOK, date: DATE, jobId: "j1", st: "open" }));
  await route("melding").handler(req("POST", "melding", { t: TOK, date: DATE, jobId: "j1", st: "done", signature: { name: "Tweede Klant", img: IMG } }));

  const lijst2 = await route("handtekening").handler(req("GET", `handtekening?date=${DATE}&jobId=j1&lijst=1`));
  assert.equal(lijst2.jsonBody.items.length, 2, "de eerste ondertekening had bewaard moeten blijven naast de tweede");
  assert.equal(new Set(lijst2.jsonBody.items.map((i) => i.id)).size, 2, "elke ondertekening moet een eigen, uniek ID hebben");

  // De eerste (oudere) ondertekening is nog in detail op te vragen, mét zijn eigen bevroren versie.
  const detail = await route("handtekening").handler(req("GET", `handtekening?date=${DATE}&jobId=j1&id=${eersteId}`));
  assert.equal(detail.status, 200);
  assert.equal(detail.jsonBody.signature.naam, "Eerste Klant");

  // De huidige status wijst naar de nieuwste (tweede) ondertekening.
  const status = await route("status").handler(req("GET", `status?date=${DATE}`));
  assert.equal(status.jsonBody.status.j1.signature.naam, "Tweede Klant");
});

test("/api/handtekening vereist het planner-wachtwoord", async () => {
  process.env.APP_PASSWORD = "geheim";
  const r = await route("handtekening").handler(req("GET", `handtekening?date=${DATE}&jobId=j1&lijst=1`));
  assert.equal(r.status, 401);
  process.env.APP_PASSWORD = "";
});

test("een latere republicatie (gewijzigde opdracht) verandert de al ondertekende snapshot niet met terugwerkende kracht", async () => {
  await route("melding").handler(req("POST", "melding", { t: TOK, date: DATE, jobId: "j1", st: "done", signature: { name: "J. de Vries", img: IMG } }));

  // Planner wijzigt en publiceert de opdracht opnieuw (bijv. een andere opmerking).
  await route("publiceer").handler(req("POST", "publiceer", {
    tokens: [{ token: TOK, wid: "w1", name: "Robin" }],
    days: [{
      date: DATE,
      routes: [{
        worker: { id: "w1" },
        visits: [{ nr: 1, customer: "Waterschap Oost", address: "Leeghwaterlaan 3",
          jobs: [{ id: "j1", plate: "S0000018", type: "Nieuwe installatie", notes: "Gewijzigd NA ondertekening" }] }],
      }],
    }],
  }));

  process.env.APP_PASSWORD = "";
  const statusResp = await route("status").handler(req("GET", `status?date=${DATE}`));
  assert.equal(statusResp.jsonBody.status.j1.signature.versie.notes, "Let op hoogspanningskast",
    "de bevroren snapshot had niet mogen meeveranderen met de republicatie");
});
