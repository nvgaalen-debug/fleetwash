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

    const text = JSON.stringify(body.data);
    const count = Math.ceil(text.length / CHUNK);
    if (count > MAX_CHUNKS) return json({ error: "Planning is te groot." }, 413);
    const expected = Number(body.version || 0);

    // Huidige metadata en versie controleren
    let meta = null;
    try {
      meta = await t.getEntity(PK, META);
    } catch (e) {
      if (e.statusCode !== 404) return json({ error: "Kon de metadata niet lezen." }, 502);
    }
    const currentVersion = meta ? Number(meta.version || 0) : 0;
    if (currentVersion !== expected) {
      return json({ error: "Iemand anders heeft de planning al opgeslagen. Ververs de pagina.", version: currentVersion }, 409);
    }

    // Elke PUT-poging schrijft zijn stukken onder een eigen, unieke generatie weg (chunkKey(i, gen)) in
    // plaats van de kale sleutel ("c0000", ...). Zonder dit zouden twee planners die (bijna) tegelijk
    // opslaan dezelfde fysieke rijen overschrijven: de optimistic-concurrency-check hieronder (op de
    // metadata-rij) voorkomt dan wel dat de VERLIEZENDE PUT een hogere versie claimt, maar diens
    // stukken konden alsnog de WINNENDE PUT's data overschrijven (of andersom) — stille datacorruptie,
    // ook al meldt de server netjes een 409. Met een eigen generatie per poging kan dat niet meer: de
    // verliezer schrijft naar rijen die niemand ooit leest, en wordt hieronder (of bij een volgende PUT)
    // gewoon opgeruimd.
    const gen = newGen();
    try {
      // 1. Stukken van déze poging wegschrijven, onder de eigen generatie
      await Promise.all(
        Array.from({ length: count }, (_, i) =>
          t.upsertEntity({ partitionKey: PK, rowKey: chunkKey(i, gen), d: text.slice(i * CHUNK, (i + 1) * CHUNK) }, "Replace")
        )
      );
      // 2. Metadata bijwerken: dit is het punt waarop deze poging officieel "wint" of niet (etag-check).
      //    Pas hierna is de nieuwe generatie zichtbaar voor lezers.
      const newMeta = { partitionKey: PK, rowKey: META, version: currentVersion + 1, chunks: count, gen, updatedAt: new Date().toISOString() };
      if (meta) await t.updateEntity(newMeta, "Replace", { etag: meta.etag || "*" });
      else await t.createEntity(newMeta);
      // 3. Pas ná het winnen: de stukken van de vórige generatie opruimen (best effort; een fout hier
      //    kost alleen wat onbenutte opslag, nooit zichtbare data).
      if (meta) {
        const oldCount = Number(meta.chunks || 0), oldGen = meta.gen;
        for (let i = 0; i < oldCount; i++) await t.deleteEntity(PK, chunkKey(i, oldGen)).catch(() => {});
      }
    } catch (e) {
      // Verloren: onze zojuist weggeschreven stukken (generatie `gen`) opruimen — ze zijn nooit door de
      // metadata aangewezen en dus nooit gelezen, maar laten liggen heeft geen zin.
      for (let i = 0; i < count; i++) await t.deleteEntity(PK, chunkKey(i, gen)).catch(() => {});
      if (e.statusCode === 412 || e.statusCode === 409) {
        return json({ error: "Iemand anders heeft de planning net opgeslagen. Ververs de pagina.", version: currentVersion }, 409);
      }
      return json({ error: "Opslaan mislukt: " + String(e.message || e).slice(0, 200) }, 502);
    }
    return json({ version: currentVersion + 1 });
  }

  return json({ error: "Alleen GET en PUT zijn toegestaan." }, 405);
}

app.http("state", { route: "state", methods: ["GET", "PUT"], authLevel: "anonymous", handler });
