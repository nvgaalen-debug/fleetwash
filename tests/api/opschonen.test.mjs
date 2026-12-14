// Test voor POST /api/opschonen: wist alle medewerker-app-data (token/route/status/msg/pod) die los van
// D (de planning zelf) in Blob Storage staat — nodig omdat "Back-up terugzetten"/"Voorbeelddata
// herstellen" anders alleen D vervangen en oude berichten, foto's, meldingen en gepubliceerde ritten
// gewoon laten staan. Draait met: npm run api
import { test } from "node:test";
import assert from "node:assert/strict";

process.env.AZURE_STORAGE_CONNECTION_STRING ||= "UseDevelopmentStorage=true";
process.env.APP_PASSWORD = "geheim";

const { ROUTES } = await import("../server/fakes/azure-functions.mjs");
const { resetBlobs, blobKeys } = await import("../server/fakes/storage-blob.mjs");
await import("../../api/src/functions/planning.mjs");

const route = (naam) => ROUTES.find((r) => r.name === `planning-${naam}`);
const PNG_1PX = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
const req = (method, path, body, pw = "geheim") => ({
  method,
  url: "http://localhost/api/" + path,
  headers: { get: (k) => (k.toLowerCase() === "x-app-password" ? pw : null) },
  json: async () => body,
});

test.beforeEach(() => resetBlobs());

async function zetVoorbeelddataNeer() {
  // Eén medewerker met token, een gepubliceerde rit, een statusmelding en een bericht — plus, ter
  // controle, een sleutel buiten de vijf medewerker-app-voorvoegsels die NIET gewist mag worden.
  await route("publiceer").handler(req("POST", "publiceer", {
    tokens: [{ token: "tok00000000000000000", wid: "w1", name: "Robin" }],
    days: [{ date: "2026-11-17", routes: [{ worker: { id: "w1" }, visits: [{ jobs: [{ id: "j1" }] }] }] }],
  }));
  await route("melding").handler(req("POST", "melding", { t: "tok00000000000000000", date: "2026-11-17", jobId: "j1", st: "done", signature: { name: "Klant", img: `data:image/png;base64,${PNG_1PX}` } }));
  await route("berichten").handler(req("POST", "berichten", { action: "send", wids: ["w1"], text: "Hoi", urgent: false }));
}

test("wist token/route/status/msg/pod/sig, en niets daarbuiten", async () => {
  await zetVoorbeelddataNeer();
  // Iets buiten de zes voorvoegsels, als controle dat opschonen niet overijverig is.
  const { getStore } = await import("../../api/src/lib/store.mjs");
  await getStore({ name: "wasroute" }).setJSON("anders/behouden", { x: 1 });

  const voor = blobKeys("wasroute");
  assert.ok(voor.some((k) => k.startsWith("token/")));
  assert.ok(voor.some((k) => k.startsWith("route/")));
  assert.ok(voor.some((k) => k.startsWith("status/")));
  assert.ok(voor.some((k) => k.startsWith("msg/")));
  assert.ok(voor.some((k) => k.startsWith("sig/")), "de ondertekening uit zetVoorbeelddataNeer() had een sig/-vermelding moeten achterlaten");

  const r = await route("opschonen").handler(req("POST", "opschonen"));
  assert.equal(r.status, 200);
  assert.ok(r.jsonBody.ok);
  assert.ok(r.jsonBody.verwijderd >= 3);

  const na = blobKeys("wasroute");
  assert.ok(!na.some((k) => /^(token|route|status|msg|pod|sig)\//.test(k)), "medewerker-app-data moet weg zijn: " + na);
  assert.ok(na.includes("anders/behouden"), "een sleutel buiten de zes voorvoegsels mag niet verdwijnen");
});

test("vereist het app-wachtwoord", async () => {
  await zetVoorbeelddataNeer();
  const r = await route("opschonen").handler(req("POST", "opschonen", undefined, "fout"));
  assert.equal(r.status, 401);
  assert.ok(blobKeys("wasroute").some((k) => k.startsWith("token/")), "bij een fout wachtwoord mag er niets gewist zijn");
});

test("werkt ook als er nog niets ligt (lege store)", async () => {
  const r = await route("opschonen").handler(req("POST", "opschonen"));
  assert.equal(r.status, 200);
  assert.equal(r.jsonBody.verwijderd, 0);
});

test("alleen POST is toegestaan", async () => {
  const r = await route("opschonen").handler(req("GET", "opschonen"));
  assert.equal(r.status, 405);
});
