// Betrouwbaarheidstest: twee planners die (bijna) tegelijk opslaan. GET /api/state levert altijd een
// versienummer mee; PUT /api/state moet die versie meesturen en krijgt een 409 als iemand anders
// ondertussen al heeft opgeslagen. Dit test dat de TWEEDE (verouderde) PUT geweigerd wordt in plaats
// van stilletjes de planning van de EERSTE planner te overschrijven (= onbedoeld gegevensverlies).
// Draait met: npm run api
import { test } from "node:test";
import assert from "node:assert/strict";

process.env.AZURE_STORAGE_CONNECTION_STRING ||= "UseDevelopmentStorage=true";
delete process.env.APP_PASSWORD;

const { ROUTES } = await import("../server/fakes/azure-functions.mjs");
const { resetTables } = await import("../server/fakes/data-tables.mjs");
await import("../../api/src/functions/state.mjs");

const stateRoute = ROUTES.find((r) => r.name === "state");
const req = (method, body) => ({
  method,
  headers: { get: () => null },
  json: async () => body,
});
const get = () => stateRoute.handler(req("GET"));
const put = (data, version) => stateRoute.handler(req("PUT", { data, version }));

test.beforeEach(() => resetTables());

test("planner A en B laden beiden versie 0; A slaat op, B's PUT op de oude versie wordt geweigerd (409), A's wijziging blijft staan", async () => {
  // Beide planners openen de app en laden dezelfde (lege) planning.
  const laadA = await get(), laadB = await get();
  assert.equal(laadA.jsonBody.version, 0);
  assert.equal(laadB.jsonBody.version, 0);

  // Planner A wijzigt iets en slaat op: lukt, versie wordt 1.
  const opslaanA = await put({ workers: [{ id: "a" }], jobs: [], note: "van A" }, 0);
  assert.equal(opslaanA.status, 200);
  assert.equal(opslaanA.jsonBody.version, 1);

  // Planner B had nog versie 0 in beeld (wist niet van A's wijziging) en probeert nu ook op te slaan.
  const opslaanB = await put({ workers: [{ id: "b" }], jobs: [], note: "van B" }, 0);
  assert.equal(opslaanB.status, 409, "B's verouderde PUT had geweigerd moeten worden");
  assert.match(opslaanB.jsonBody.error, /iemand anders|ververs/i);
  assert.equal(opslaanB.jsonBody.version, 1, "de fout meldt de actuele serverversie, zodat B opnieuw kan laden");

  // Belangrijkste controle: A's wijziging is niet overschreven of kwijtgeraakt.
  const na = await get();
  assert.equal(na.jsonBody.version, 1);
  assert.equal(na.jsonBody.data.note, "van A");
});

test("planner B ververst na de 409 en slaat daarna wel succesvol op (geen blijvende blokkade)", async () => {
  await put({ workers: [{ id: "a" }], jobs: [], note: "van A" }, 0);
  const afgewezen = await put({ workers: [{ id: "b" }], jobs: [], note: "van B (oud)" }, 0);
  assert.equal(afgewezen.status, 409);

  // B ververst de pagina (haalt de actuele planning + versie opnieuw op) en slaat zijn wijziging daarna
  // opnieuw op, nu met de juiste versie.
  const ververst = await get();
  const opnieuw = await put({ workers: [{ id: "a" }, { id: "b" }], jobs: [], note: "van B (na verversen)" }, ververst.jsonBody.version);
  assert.equal(opnieuw.status, 200);
  assert.equal(opnieuw.jsonBody.version, 2);

  const eind = await get();
  assert.equal(eind.jsonBody.data.note, "van B (na verversen)");
});

test("twee PUT's exact tegelijk (Promise.all) op dezelfde versie: precies één lukt, de ander krijgt 409, geen dataverlies", async () => {
  await put({ workers: [], jobs: [], note: "start" }, 0); // versie 1
  const basis = (await get()).jsonBody.version; // 1

  const notes = { 1: "gelijktijdig-1", 2: "gelijktijdig-2" };
  const [r1, r2] = await Promise.all([
    put({ workers: [{ id: "x" }], jobs: [], note: notes[1] }, basis),
    put({ workers: [{ id: "y" }], jobs: [], note: notes[2] }, basis),
  ]);
  const statussen = [r1.status, r2.status].sort();
  assert.deepEqual(statussen, [200, 409], "van twee gelijktijdige PUT's op dezelfde versie moet er precies één lukken");

  // De server moet exact de data van de winnende PUT bewaren, niet een mengvorm of de verliezer.
  const gewonnenNote = r1.status === 200 ? notes[1] : notes[2];
  const eind = await get();
  assert.equal(eind.jsonBody.data.note, gewonnenNote);
});
