// Wasroute Planner - automatische dagelijkse back-up.
//
// Dit gebeurt niet op een vast tijdstip 's nachts, maar zodra een planner de app opent en er nog
// geen back-up van vandaag is: de browser roept dan eenmalig POST /api/backup aan, die een
// momentopname van de actuele planning wegschrijft. Zelfde opzet als de dagelijkse
// OpenRouteService-ophaling (zie D.orsDag / orsDagelijks() in js/05b-sync.js) en om dezelfde reden:
// Azure Static Web Apps' meegeleverde Functions ondersteunen alleen HTTP-triggers, geen timer-
// triggers, dus een echte nachtelijke cronjob is hier niet beschikbaar. Praktisch maakt dit weinig
// verschil: zolang de app die dag door iemand wordt geopend (en dat is voor een planningsapp vrijwel
// altijd zo), staat er aan het eind van de dag een back-up klaar.
//
// Opslag: Azure Blob Storage, container "wasroute": backup/<jjjj-mm-dd>.json
// Bewaartermijn: de laatste BEWAAR_DAGEN back-ups; oudere worden automatisch opgeruimd.
//
// GET  /api/backup                  -> { items: ["2026-12-11", "2026-12-10", ...] }  (nieuwste eerst)
// GET  /api/backup?datum=JJJJ-MM-DD -> { datum, data, version, aangemaakt }           (één back-up)
// POST /api/backup                  -> { ok, datum } of { ok:false, reden }           (back-up van
//                                        vandaag, alleen als die er nog niet is)

import { app } from "@azure/functions";
import { getStore } from "../lib/store.mjs";
import { readState } from "./state.mjs";

const BEWAAR_DAGEN = 30;
const isDatum = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s || "");

const json = (data, status = 200) => ({
  status,
  headers: { "cache-control": "no-store" },
  jsonBody: data,
});

// Datum in Europe/Amsterdam (niet UTC): "vandaag" sluit zo aan bij de gebruiker, niet bij de server.
function vandaag() {
  return new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Amsterdam" });
}

async function handler(req) {
  const pw = process.env.APP_PASSWORD;
  if (pw && req.headers.get("x-app-password") !== pw) return json({ error: "Wachtwoord vereist." }, 401);

  const store = getStore({ name: "wasroute" });

  try {
    if (req.method === "POST") {
      const datum = vandaag();
      const key = `backup/${datum}.json`;
      if (await store.get(key, { type: "json" })) return json({ ok: true, datum, al: true });

      const state = await readState();
      if (!state.data) return json({ ok: false, reden: "Nog geen planning om te back-uppen." });
      await store.setJSON(key, { data: state.data, version: state.version, aangemaakt: new Date().toISOString() });

      // Oude back-ups opruimen: alleen de laatste BEWAAR_DAGEN bewaren.
      const { blobs } = await store.list({ prefix: "backup/" });
      const keys = blobs.map((b) => b.key).sort().reverse();
      for (const oud of keys.slice(BEWAAR_DAGEN)) await store.delete(oud);

      return json({ ok: true, datum });
    }

    const url = new URL(req.url);
    const datum = url.searchParams.get("datum");
    if (datum) {
      if (!isDatum(datum)) return json({ error: "Ongeldige datum." }, 400);
      const item = await store.get(`backup/${datum}.json`, { type: "json" });
      if (!item) return json({ error: "Geen back-up gevonden voor deze datum." }, 404);
      return json({ datum, ...item });
    }

    const { blobs } = await store.list({ prefix: "backup/" });
    const items = blobs
      .map((b) => (/^backup\/(\d{4}-\d{2}-\d{2})\.json$/.exec(b.key) || [])[1])
      .filter(Boolean)
      .sort()
      .reverse();
    return json({ items });
  } catch (e) {
    if (req.method === "POST") return json({ ok: false, reden: "Back-up maken mislukt: " + String(e.message || e).slice(0, 200) });
    return json({ error: "Serverfout: " + String(e.message || e).slice(0, 200) }, 502);
  }
}

app.http("backup", { route: "backup", methods: ["GET", "POST"], authLevel: "anonymous", handler });
