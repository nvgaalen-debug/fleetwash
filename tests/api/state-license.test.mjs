// Test voor de licentie/staffel-handhaving in api/src/functions/state.mjs en het nieuwe
// api/src/functions/license.mjs, met Table Storage in het geheugen (geen Azure-account).
// Draait met: npm run api
import { test } from "node:test";
import assert from "node:assert/strict";

process.env.AZURE_STORAGE_CONNECTION_STRING ||= "UseDevelopmentStorage=true";
process.env.APP_PASSWORD = "geheim";
process.env.LICENSE_TIER = "basic";
process.env.LICENSE_LIMITS = "workers:2";

const { ROUTES } = await import("../server/fakes/azure-functions.mjs");
const { resetTables } = await import("../server/fakes/data-tables.mjs");
await import("../../api/src/functions/state.mjs");
await import("../../api/src/functions/license.mjs");

const stateRoute = ROUTES.find((r) => r.name === "state");
const licenseRoute = ROUTES.find((r) => r.name === "license");
const req = (method, body, pw = "geheim") => ({
  method,
  headers: { get: (k) => (k.toLowerCase() === "x-app-password" ? pw : null) },
  json: async () => body,
});

test.beforeEach(() => resetTables());

test("license GET zonder planning geeft tier en aantal 0", async () => {
  const r = await licenseRoute.handler(req("GET"));
  assert.equal(r.status, 200);
  assert.deepEqual(r.jsonBody, { tier: "basic", limieten: { workers: { aantal: 0, limiet: 2, vol: false } } });
});

test("PUT binnen de limiet lukt gewoon", async () => {
  const r = await stateRoute.handler(req("PUT", { data: { workers: [{ id: 1 }, { id: 2 }] }, version: 0 }));
  assert.equal(r.status, 200);
  assert.equal(r.jsonBody.version, 1);
});

test("PUT over de limiet geeft 422 met de overschrijding", async () => {
  const r = await stateRoute.handler(req("PUT", { data: { workers: [{ id: 1 }, { id: 2 }, { id: 3 }] }, version: 0 }));
  assert.equal(r.status, 422);
  assert.deepEqual(r.jsonBody.overschreden, [{ sleutel: "workers", aantal: 3, limiet: 2 }]);
});

test("license GET weerspiegelt een eerder opgeslagen aantal (vol = true op de limiet)", async () => {
  await stateRoute.handler(req("PUT", { data: { workers: [{ id: 1 }, { id: 2 }] }, version: 0 }));
  const r = await licenseRoute.handler(req("GET"));
  assert.deepEqual(r.jsonBody.limieten.workers, { aantal: 2, limiet: 2, vol: true });
});

test("license GET zonder wachtwoord geeft 401", async () => {
  const r = await licenseRoute.handler(req("GET", undefined, "fout"));
  assert.equal(r.status, 401);
});

// Regressietest op de grens zelf, bij realistische staffelgroottes (niet alleen de kleine limiet van
// 2 hierboven): precies op de limiet moet lukken, één erover moet geweigerd worden, en license GET
// moet "vol" correct melden op elke grootte.
for (const n of [10, 15, 20, 25]) {
  test(`staffel van ${n}: precies ${n} medewerkers lukt, ${n + 1} wordt geweigerd`, async () => {
    resetTables();
    process.env.LICENSE_LIMITS = `workers:${n}`;

    const precies = Array.from({ length: n }, (_, i) => ({ id: i }));
    const rOk = await stateRoute.handler(req("PUT", { data: { workers: precies }, version: 0 }));
    assert.equal(rOk.status, 200, `PUT met precies ${n} medewerkers hoort te lukken`);

    const statusOpGrens = await licenseRoute.handler(req("GET"));
    assert.deepEqual(statusOpGrens.jsonBody.limieten.workers, { aantal: n, limiet: n, vol: true });

    const overGrens = [...precies, { id: "extra" }];
    const rFout = await stateRoute.handler(req("PUT", { data: { workers: overGrens }, version: 1 }));
    assert.equal(rFout.status, 422, `PUT met ${n + 1} medewerkers hoort geweigerd te worden`);
    assert.deepEqual(rFout.jsonBody.overschreden, [{ sleutel: "workers", aantal: n + 1, limiet: n }]);

    // Geweigerde PUT mag de opgeslagen planning niet hebben aangetast (nog steeds `n`, niet `n+1`).
    const naGeweigerd = await licenseRoute.handler(req("GET"));
    assert.equal(naGeweigerd.jsonBody.limieten.workers.aantal, n);
  });
}
