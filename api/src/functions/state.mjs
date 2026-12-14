// Wasroute Planner - gedeelde planning (alle planners zien dezelfde gegevens).
// Opslag: Azure Table Storage in hetzelfde storage-account als de rest van de app.
//
// Omgevingsvariabelen (Azure Static Web App > Settings > Environment variables):
//   AZURE_STORAGE_CONNECTION_STRING  verplicht (bestaat al)
//   APP_PASSWORD                     optioneel: zelfde wachtwoord als de rest van de app
//
// GET  /api/state                    -> { data, version }   (data = null als er nog niets is)
// PUT  /api/state  { data, version } -> { version }          (409 als iemand anders al opsloeg)
//
// Opslag in Table Storage: één metadata-rij (versie, aantal stukken) en daarnaast de planning
// in stukken van 30.000 tekens, elk in een eigen rij. Table Storage staat maximaal 64 KB per
// property en 1 MB per rij toe, daarom niet alles in één rij.
//
// Licentie/staffel (optioneel, zie lib/license.mjs): is LICENSE_LIMITS ingesteld (bijv.
// "workers:10"), dan weigert een PUT met status 422 zodra dat veld in `data` meer elementen bevat
// dan de limiet. Geen limieten ingesteld = geen gedragsverschil. Zie functions/license.mjs voor een
// eindpunt dat de huidige stand teruggeeft.

import { app } from "@azure/functions";
import { TableClient } from "@azure/data-tables";
import { controleerLimieten } from "../lib/license.mjs";

const TABLE = "plannerstate";
const PK = "planner";
const META = "meta";
const CHUNK = 30000;          // tekens per rij (ruim onder de limiet van 64 KB)
const MAX_CHUNKS = 400;       // ~12 MB planning als bovengrens

const json = (data, status = 200) => ({
  status,
  headers: { "cache-control": "no-store" },
  jsonBody: data,
});

let tableReady;
function table() {
  if (!tableReady) {
    const conn = process.env.AZURE_STORAGE_CONNECTION_STRING;
    if (!conn) throw new Error("AZURE_STORAGE_CONNECTION_STRING is niet ingesteld.");
    const client = TableClient.fromConnectionString(conn, TABLE);
    tableReady = client.createTable().catch(() => {}).then(() => client);
  }
  return tableReady;
}

// chunkKey(i, gen): gen is een korte, willekeurige "generatie"-code die per PUT-poging uniek is (zie
// hieronder). Zonder gen (oude, vóór deze fix geschreven rijen) wordt de kale sleutel gebruikt, zodat
// bestaande planningen gewoon leesbaar blijven.
const chunkKey = (i, gen) => "c" + String(i).padStart(4, "0") + (gen ? "-" + gen : "");
const newGen = () => Math.random().toString(36).slice(2, 8);

async function readChunks(t, count, gen) {
  const parts = await Promise.all(
    Array.from({ length: count }, (_, i) => t.getEntity(PK, chunkKey(i, gen)).then((e) => e.d || ""))
  );
  return parts.join("");
}

// Leest de huidige planning (zelfde logica als GET /api/state), voor hergebruik door andere
// functions (bijv. backup.mjs) zonder de Table Storage-chunklogica te dupliceren.
export async function readState() {
  const t = await table();
  let meta;
  try {
    meta = await t.getEntity(PK, META);
  } catch (e) {
    if (e.statusCode === 404) return { data: null, version: 0 };
    throw e;
  }
  const text = await readChunks(t, Number(meta.chunks || 0), meta.gen);
  return { data: JSON.parse(text), version: Number(meta.version || 0) };
}

// writeState(data, expectedVersion): de kernlogica van PUT /api/state (chunken, wegschrijven onder
// een eigen generatie, optimistic-concurrency-check op de metadata), los van het HTTP-verzoek zodat
// zowel de handler hieronder als updateState() (voor server-side achtergrondtaken, zoals de
// herinneringsmail-timer in reminders.mjs) 'm kunnen gebruiken.
async function writeState(data, expectedVersion) {
  const t = await table();
  const text = JSON.stringify(data);
  const count = Math.ceil(text.length / CHUNK);
  if (count > MAX_CHUNKS) return { ok: false, status: 413, error: "Planning is te groot." };

  let meta = null;
  try {
    meta = await t.getEntity(PK, META);
  } catch (e) {
    if (e.statusCode !== 404) return { ok: false, status: 502, error: "Kon de metadata niet lezen." };
  }
  const currentVersion = meta ? Number(meta.version || 0) : 0;
  if (currentVersion !== expectedVersion) {
    return { ok: false, status: 409, error: "Iemand anders heeft de planning al opgeslagen.", version: currentVersion };
  }

  const gen = newGen();
  try {
    await Promise.all(
      Array.from({ length: count }, (_, i) =>
        t.upsertEntity({ partitionKey: PK, rowKey: chunkKey(i, gen), d: text.slice(i * CHUNK, (i + 1) * CHUNK) }, "Replace")
      )
    );
    const newMeta = { partitionKey: PK, rowKey: META, version: currentVersion + 1, chunks: count, gen, updatedAt: new Date().toISOString() };
    if (meta) await t.updateEntity(newMeta, "Replace", { etag: meta.etag || "*" });
    else await t.createEntity(newMeta);
    if (meta) {
      const oldCount = Number(meta.chunks || 0), oldGen = meta.gen;
      for (let i = 0; i < oldCount; i++) await t.deleteEntity(PK, chunkKey(i, oldGen)).catch(() => {});
    }
  } catch (e) {
    for (let i = 0; i < count; i++) await t.deleteEntity(PK, chunkKey(i, gen)).catch(() => {});
    if (e.statusCode === 412 || e.statusCode === 409) {
      return { ok: false, status: 409, error: "Iemand anders heeft de planning net opgeslagen.", version: currentVersion };
    }
    return { ok: false, status: 502, error: "Opslaan mislukt: " + String(e.message || e).slice(0, 200) };
  }
  return { ok: true, version: currentVersion + 1 };
}

// updateState(mutate): lees de huidige planning, laat mutate(data) 'm aanpassen (in-place of door een
// nieuw object terug te geven; niets teruggeven of dezelfde data ongewijzigd laten slaat het schrijven
// over) en schrijf terug, met een paar pogingen bij een 409 (iemand anders sloeg tegelijk op) — elke
// hernieuwde poging leest opnieuw en past mutate() opnieuw toe, zodat die altijd op de actuele stand
// werkt. Voor server-side achtergrondtaken (zie reminders.mjs) die geen HTTP-verzoek hebben; de
// licentielimiet (controleerLimieten) geldt hier bewust niet — dit is geen door de gebruiker
// geïnitieerde groei van de planning, maar een kleine, interne aanvulling (bijv. een logregel).
export async function updateState(mutate, { pogingen = 5 } = {}) {
  for (let i = 0; i < pogingen; i++) {
    const { data, version } = await readState();
    const next = mutate(data || {});
    if (!next) return { ok: true, changed: false };
    const r = await writeState(next, version);
    if (r.ok) return { ok: true, changed: true, version: r.version };
    if (r.status !== 409) return { ok: false, error: r.error };
  }
  return { ok: false, error: "Opslaan mislukt na meerdere pogingen (bleef conflicteren)." };
}

async function handler(req) {
  const pw = process.env.APP_PASSWORD;
  if (pw && req.headers.get("x-app-password") !== pw) return json({ error: "Wachtwoord vereist." }, 401);

  let t;
  try {
    t = await table();
  } catch (e) {
    return json({ error: e.message }, 500);
  }

  if (req.method === "GET") {
    try {
      const { data, version } = await readState();
      return json({ data, version });
    } catch (e) {
      return json({ error: "Kon de planning niet lezen: " + String(e.message || e).slice(0, 200) }, 502);
    }
  }

  if (req.method === "PUT") {
    let body;
    try {
      body = await req.json();
    } catch {
      return json({ error: "Ongeldig verzoek." }, 400);
    }
    if (!body || typeof body.data !== "object" || body.data === null) return json({ error: "Geen planning meegestuurd." }, 400);

    // Licentie/staffel: alleen actief als LICENSE_LIMITS is ingesteld (zie lib/license.mjs). Geen
    // limieten ingesteld -> controleerLimieten geeft altijd null, dit blok doet dan niets.
    const overschreden = controleerLimieten(body.data);
    if (overschreden) return json({ error: "Limiet van het abonnement overschreden.", overschreden }, 422);

    const expected = Number(body.version || 0);
    const r = await writeState(body.data, expected);
    if (!r.ok) return json({ error: r.error + (r.status === 409 ? " Ververs de pagina." : ""), ...(r.version != null ? { version: r.version } : {}) }, r.status);
    return json({ version: r.version });
  }

  return json({ error: "Alleen GET en PUT zijn toegestaan." }, 405);
}

app.http("state", { route: "state", methods: ["GET", "PUT"], authLevel: "anonymous", handler });
