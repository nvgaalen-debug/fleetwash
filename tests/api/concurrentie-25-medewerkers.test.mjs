// Gelijktijdigheidstest: kunnen 25 medewerkers daadwerkelijk TEGELIJK met de app werken (niet alleen
// na elkaar)? Dit is een ander soort test dan de licentie-grenstests (die controleren of de 25e
// medewerker als data-record wordt geweigerd/toegelaten) — hier simuleren we 25 echte, gelijktijdige
// API-aanroepen zoals de medewerker-app ze zou doen, en controleren of niets vastloopt, crasht of
// stilletjes data verliest.
//
// Let op de grenzen van deze test: de opslag hier is de in-memory nepversie van Azure Blob Storage
// (tests/server/fakes/storage-blob.mjs), niet de echte Azure-infrastructuur. Dat is prima om
// logicafouten (races, verloren writes) op te sporen, maar zegt niets over netwerklatentie, Azure's
// eigen doorvoerlimieten, of hoe 25 echte telefoons over een mobiel netwerk zich gedragen — dat is een
// andere (infrastructuur-)test die alleen tegen een echte/staging-omgeving gedaan kan worden.
import { test } from "node:test";
import assert from "node:assert/strict";

process.env.AZURE_STORAGE_CONNECTION_STRING ||= "UseDevelopmentStorage=true";
delete process.env.APP_PASSWORD;

const { ROUTES } = await import("../server/fakes/azure-functions.mjs");
const { resetBlobs } = await import("../server/fakes/storage-blob.mjs");
await import("../../api/src/functions/planning.mjs");
const route = (naam) => ROUTES.find((r) => r.name === `planning-${naam}`);

const N = 25;
const DATE = "2026-11-26";
// Minimale geldige 1x1-PNG (base64), voor meldingen met st:"done" — die vereisen sinds de
// handtekening-verplichting een geldige signature.img, zie api/src/functions/planning.mjs.
const PNG_1PX = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

function req(method, path, body) {
  return {
    method,
    url: "http://localhost/api/" + path,
    headers: { get: () => null },
    json: async () => body,
  };
}

test.beforeEach(() => resetBlobs());

test(`${N} medewerkers tegelijk hun eigen planning ophalen: iedereen krijgt zijn eigen, juiste rit`, async () => {
  // Opzet: planner publiceert voor elk van de N medewerkers een eigen token en een eigen rit.
  const tokens = Array.from({ length: N }, (_, i) => "tok" + String(i).padStart(20, "0"));
  const dagen = [{
    date: DATE,
    routes: Array.from({ length: N }, (_, i) => ({
      worker: { id: "w" + i },
      visits: [{ jobs: [{ id: "j" + i }] }],
    })),
  }];
  const publiceerBody = {
    tokens: tokens.map((t, i) => ({ token: t, wid: "w" + i, name: "Medewerker " + i })),
    days: dagen,
  };
  const pub = await route("publiceer").handler(req("POST", "publiceer", publiceerBody));
  assert.equal(pub.status, 200);
  assert.equal(pub.jsonBody.routes, N);

  // De eigenlijke test: alle N medewerkers vragen TEGELIJK (Promise.all, niet na elkaar) hun eigen
  // planning op.
  const t0 = Date.now();
  const resultaten = await Promise.all(
    tokens.map((t, i) => route("mijn-planning").handler(req("GET", `mijn-planning?t=${t}&date=${DATE}`)))
  );
  const duur = Date.now() - t0;

  for (let i = 0; i < N; i++) {
    const r = resultaten[i];
    assert.equal(r.status, 200, `medewerker ${i} kreeg geen 200`);
    assert.equal(r.jsonBody.name, "Medewerker " + i, `medewerker ${i} kreeg andermans naam/rit terug`);
    assert.equal(r.jsonBody.route.visits[0].jobs[0].id, "j" + i, `medewerker ${i} kreeg andermans klus terug`);
  }
  assert.ok(duur < 5000, `25 gelijktijdige aanvragen duurden ${duur}ms (verwacht ruim onder 5000ms in de testopstelling)`);
});

test(`${N} medewerkers melden tegelijk hun klus gereed: alle 25 meldingen komen aan, niets gaat verloren`, async () => {
  const tokens = Array.from({ length: N }, (_, i) => "tok" + String(i).padStart(20, "0"));
  const publiceerBody = {
    tokens: tokens.map((t, i) => ({ token: t, wid: "w" + i, name: "Medewerker " + i })),
    days: [{
      date: DATE,
      routes: Array.from({ length: N }, (_, i) => ({
        worker: { id: "w" + i },
        visits: [{ jobs: [{ id: "j" + i }] }],
      })),
    }],
  };
  await route("publiceer").handler(req("POST", "publiceer", publiceerBody));

  // Alle 25 medewerkers melden TEGELIJK hun eigen (verschillende) klus als gereed.
  const resultaten = await Promise.all(
    tokens.map((t, i) =>
      route("melding").handler(req("POST", "melding", { t, date: DATE, jobId: "j" + i, st: "done", signature: { name: "Klant " + i, img: `data:image/png;base64,${PNG_1PX}`, tz: "Europe/Amsterdam" } }))
    )
  );
  for (let i = 0; i < N; i++) assert.equal(resultaten[i].status, 200, `melding van medewerker ${i} mislukte`);

  // Controle: de planner moet alle 25 meldingen terugzien, geen enkele verloren door de gelijktijdigheid.
  process.env.APP_PASSWORD = ""; // plannerOk vereist geen wachtwoord als APP_PASSWORD leeg is
  const statusResp = await route("status").handler(req("GET", `status?date=${DATE}`));
  assert.equal(statusResp.status, 200);
  const gemeld = Object.keys(statusResp.jsonBody.status);
  assert.equal(gemeld.length, N, `verwachtte ${N} meldingen, kreeg er ${gemeld.length}`);
  for (let i = 0; i < N; i++) assert.equal(statusResp.jsonBody.status["j" + i].st, "done");
});
