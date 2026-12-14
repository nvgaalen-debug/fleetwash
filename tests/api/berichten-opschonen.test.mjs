// Test voor POST /api/berichten { action: "wis", van, tot }: berichten van een gekozen periode
// gericht verwijderen (naast het al bestaande automatische vervallen na 30 dagen). Draait met: npm run api
import { test } from "node:test";
import assert from "node:assert/strict";

process.env.AZURE_STORAGE_CONNECTION_STRING ||= "UseDevelopmentStorage=true";
process.env.APP_PASSWORD = "geheim";

const { ROUTES } = await import("../server/fakes/azure-functions.mjs");
const { resetBlobs, blobKeys } = await import("../server/fakes/storage-blob.mjs");
const { getStore } = await import("../../api/src/lib/store.mjs");
await import("../../api/src/functions/planning.mjs");

const store = getStore({ name: "wasroute" });
const route = ROUTES.find((r) => r.name === "planning-berichten").handler;
const req = (method, body, pw = "geheim") => ({
  method,
  url: "http://localhost/api/berichten",
  headers: { get: (k) => (k.toLowerCase() === "x-app-password" ? pw : null) },
  json: async () => body,
});

test.beforeEach(() => resetBlobs());

async function zetBerichtNeer(wid, id, at) {
  await store.setJSON(`msg/${wid}/${id}`, { id, wid, from: "planner", text: "hoi", at, readAt: null });
}

test("verwijdert alleen berichten binnen het opgegeven datumbereik", async () => {
  await zetBerichtNeer("w1", "a", "2026-11-01T09:00:00.000Z");
  await zetBerichtNeer("w1", "b", "2026-11-15T09:00:00.000Z");
  await zetBerichtNeer("w2", "c", "2026-12-01T09:00:00.000Z");

  const r = await route(req("POST", { action: "wis", van: "2026-11-01", tot: "2026-11-30" }));
  assert.equal(r.status, 200);
  assert.equal(r.jsonBody.verwijderd, 2);

  const over = blobKeys("wasroute");
  assert.deepEqual(over, ["msg/w2/c"]);
});

test("zonder wachtwoord (of fout wachtwoord): 401, niets verwijderd", async () => {
  await zetBerichtNeer("w1", "a", "2026-11-01T09:00:00.000Z");
  const r = await route(req("POST", { action: "wis", van: "2026-11-01", tot: "2026-11-30" }, "verkeerd"));
  assert.equal(r.status, 401);
  assert.deepEqual(blobKeys("wasroute"), ["msg/w1/a"]);
});

test("ongeldig datumbereik ('van' na 'tot'): 400", async () => {
  const r = await route(req("POST", { action: "wis", van: "2026-12-01", tot: "2026-11-01" }));
  assert.equal(r.status, 400);
});

test("geen berichten in de periode: 0 verwijderd, geen fout", async () => {
  await zetBerichtNeer("w1", "a", "2026-11-01T09:00:00.000Z");
  const r = await route(req("POST", { action: "wis", van: "2026-01-01", tot: "2026-01-31" }));
  assert.equal(r.status, 200);
  assert.equal(r.jsonBody.verwijderd, 0);
  assert.deepEqual(blobKeys("wasroute"), ["msg/w1/a"]);
});
