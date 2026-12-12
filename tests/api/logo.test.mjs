// Test voor /api/logo: het optionele bedrijfslogo voor in de e-mailbevestiging. POST (uploaden/
// verwijderen) is voor de planner (APP_PASSWORD); GET moet juist publiek en ongeauthenticeerd zijn,
// want een e-mailclient laadt afbeeldingen zonder wachtwoord. Draait met: npm run api
import { test } from "node:test";
import assert from "node:assert/strict";

process.env.AZURE_STORAGE_CONNECTION_STRING ||= "UseDevelopmentStorage=true";
process.env.APP_PASSWORD = "geheim";

const { ROUTES } = await import("../server/fakes/azure-functions.mjs");
const { resetBlobs } = await import("../server/fakes/storage-blob.mjs");
await import("../../api/src/functions/planning.mjs");

const handler = ROUTES.find((r) => r.name === "planning-logo").handler;
const req = (method, body, pw) => ({
  method,
  url: "http://localhost/api/logo",
  headers: { get: (k) => (k.toLowerCase() === "x-app-password" ? (pw === undefined ? "geheim" : pw) : null) },
  json: async () => body,
});

test.beforeEach(() => resetBlobs());

// Kleinste geldige PNG (1x1 transparante pixel), als data-URL.
const PIXEL_PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

test("GET zonder logo: 404, duidelijke melding", async () => {
  const r = await handler(req("GET"));
  assert.equal(r.status, 404);
  assert.match(r.jsonBody.error, /Geen logo/);
});

test("POST zonder (of met fout) wachtwoord: 401, er wordt niets opgeslagen", async () => {
  const r = await handler(req("POST", { image: PIXEL_PNG }, "verkeerd"));
  assert.equal(r.status, 401);
  const g = await handler(req("GET"));
  assert.equal(g.status, 404);
});

test("POST met ongeldige data: 400", async () => {
  const r = await handler(req("POST", { image: "data:text/plain;base64,aGk=" }));
  assert.equal(r.status, 400);
});

test("POST met een te grote afbeelding: 413", async () => {
  const big = "data:image/png;base64," + Buffer.alloc(500_000, 1).toString("base64");
  const r = await handler(req("POST", { image: big }));
  assert.equal(r.status, 413);
});

test("logo uploaden, publiek (zonder wachtwoord) ophalen, en weer verwijderen", async () => {
  const up = await handler(req("POST", { image: PIXEL_PNG }));
  assert.equal(up.status, 200);
  assert.equal(up.jsonBody.ok, true);

  // GET heeft geen wachtwoord nodig — dat is het hele punt (e-mailclients sturen er geen mee).
  const g = await handler(req("GET", undefined, null));
  assert.equal(g.status, 200);
  assert.equal(g.headers["content-type"], "image/png");
  assert.ok(Buffer.isBuffer(g.body) && g.body.length > 0);

  const del = await handler(req("POST", { action: "wis" }));
  assert.equal(del.status, 200);
  const g2 = await handler(req("GET", undefined, null));
  assert.equal(g2.status, 404);
});

test("alleen GET of POST toegestaan", async () => {
  const r = await handler(req("DELETE"));
  assert.equal(r.status, 405);
});
