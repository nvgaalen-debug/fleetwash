// Test voor api/src/functions/reistijden.mjs: timeout en de enkele herhaling bij een tijdelijke ORS-fout.
// Draait met de Azure-nepmodule (zoals de testserver), zodat api/src ongewijzigd blijft:
//   node --experimental-loader=../server/loader.mjs --test reistijden.test.mjs
import { test, before, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";

process.env.ORS_API_KEY = "test-sleutel";
delete process.env.APP_PASSWORD;

const { ROUTES } = await import("../server/fakes/azure-functions.mjs");
await import("../../api/src/functions/reistijden.mjs");
const handler = ROUTES.find(r => r.name === "reistijden").handler;

const body = { locations: [[5.12, 52.09], [5.39, 51.44]], sources: [0], destinations: [1] };
const req = (b = body) => ({ method: "POST", headers: { get: () => null }, json: async () => b });

let origFetch, calls;
before(() => { origFetch = global.fetch; });
beforeEach(() => { calls = []; });
afterEach(() => { global.fetch = origFetch; });

function mockFetch(responses) {
  let i = 0;
  global.fetch = async (url, opts) => {
    calls.push({ url, opts });
    const next = responses[Math.min(i, responses.length - 1)]; i++;
    if (next.throw) throw next.throw;
    return { ok: next.status < 300, status: next.status, json: async () => next.body ?? {} };
  };
}

test("directe 200: geen herhaling nodig", async () => {
  mockFetch([{ status: 200, body: { durations: [[600]], distances: [[10]] } }]);
  const r = await handler(req());
  assert.equal(r.status, 200);
  assert.deepEqual(r.jsonBody.durations, [[600]]);
  assert.equal(calls.length, 1);
});

test("eerste poging 500, tweede poging 200: één herhaling, lukt alsnog", async () => {
  mockFetch([{ status: 500, body: { error: "tijdelijk" } }, { status: 200, body: { durations: [[600]], distances: [[10]] } }]);
  const r = await handler(req());
  assert.equal(r.status, 200);
  assert.equal(calls.length, 2);
});

test("twee keer 500: geeft na de ene herhaling op met een nette foutmelding", async () => {
  mockFetch([{ status: 500, body: { error: "kapot" } }, { status: 500, body: { error: "kapot" } }]);
  const r = await handler(req());
  assert.equal(r.status, 502);
  assert.equal(calls.length, 2);
  assert.match(r.jsonBody.error, /kapot/);
});

test("aanhoudende 429 (rate limit): blijft 429, na één herhaling", async () => {
  mockFetch([{ status: 429, body: { error: "rate limit" } }, { status: 429, body: { error: "rate limit" } }]);
  const r = await handler(req());
  assert.equal(r.status, 429);
  assert.equal(calls.length, 2);
});

test("400 (ongeldig verzoek aan ORS): geen zinloze herhaling", async () => {
  mockFetch([{ status: 400, body: { error: "bad request" } }, { status: 200, body: {} }]);
  const r = await handler(req());
  assert.equal(r.status, 502); // ORS-fout wordt als 502 doorgegeven aan de client
  assert.equal(calls.length, 1, "een 400 is geen tijdelijke fout en wordt niet herhaald");
});

test("timeout/netwerkfout bij beide pogingen: duidelijke fout, geen crash", async () => {
  const timeoutErr = Object.assign(new Error("aborted"), { name: "TimeoutError" });
  mockFetch([{ throw: timeoutErr }, { throw: timeoutErr }]);
  const r = await handler(req());
  assert.equal(r.status, 502);
  assert.equal(calls.length, 2);
  assert.match(r.jsonBody.error, /niet op tijd/);
});

test("timeout eerste poging, 200 op de herhaling: herstelt zichzelf", async () => {
  const timeoutErr = Object.assign(new Error("aborted"), { name: "TimeoutError" });
  mockFetch([{ throw: timeoutErr }, { status: 200, body: { durations: [[600]], distances: [[10]] } }]);
  const r = await handler(req());
  assert.equal(r.status, 200);
  assert.equal(calls.length, 2);
});

test("elke aanroep aan ORS krijgt een eigen timeout (AbortSignal)", async () => {
  mockFetch([{ status: 200, body: {} }]);
  await handler(req());
  assert.ok(calls[0].opts.signal, "fetch naar ORS moet een signal (timeout) meekrijgen");
});

test("roept het huidige HeiGIT-adres aan, niet het per 28-09-2026 uitgezette api.openrouteservice.org", async () => {
  mockFetch([{ status: 200, body: { durations: [[600]], distances: [[10]] } }]);
  await handler(req());
  assert.equal(calls[0].url, "https://api.heigit.org/openrouteservice/v2/matrix/driving-car");
});

test("410 (oud, uitgezet adres): geen zinloze herhaling, duidelijke foutmelding", async () => {
  mockFetch([{ status: 410, body: { error: "Gone" } }, { status: 200, body: {} }]);
  const r = await handler(req());
  assert.equal(r.status, 502);
  assert.equal(calls.length, 1, "een 410 is geen tijdelijke fout en wordt niet herhaald");
  assert.match(r.jsonBody.error, /Gone/);
});
