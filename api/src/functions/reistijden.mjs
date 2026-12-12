// Wasroute Planner - echte rijtijden via OpenRouteService (Matrix API).
// De sleutel staat als omgevingsvariabele in Azure en komt nooit in de browser.
//
// Omgevingsvariabelen (Azure Static Web App > Settings > Environment variables):
//   ORS_API_KEY    verplicht: sleutel van https://openrouteservice.org (gratis account)
//   APP_PASSWORD   optioneel: zelfde wachtwoord als voor publiceren en AI
//
// POST /api/reistijden  { locations: [[lng,lat],...], sources: [i,...], destinations: [j,...] }
// -> { durations: [[seconden]], distances: [[km]] }   (rijen = sources, kolommen = destinations)

import { app } from "@azure/functions";

const json = (data, status = 200) => ({
  status,
  headers: { "cache-control": "no-store" },
  jsonBody: data,
});

const MAX_LOCATIONS = 120;
const TIMEOUT_MS = 8000;      // ORS mag 8 sec de tijd nemen; daarna geven we het op voor deze poging
const RETRY_DELAY_MS = 2000;  // één keer opnieuw proberen na een korte pauze
const RETRYABLE = new Set([429, 500, 502, 503, 504]); // tijdelijke fouten; een 4xx (anders dan 429) heeft geen zin om te herhalen

const wait = (ms) => new Promise((res) => setTimeout(res, ms));

async function callORS(body, key) {
  // Let op: api.openrouteservice.org is per 28-09-2026 definitief uitgezet (migratie naar HeiGIT);
  // zie https://ask.openrouteservice.org/t/deprecating-api-openrouteservice-org-in-favour-of-api-heigit-org/7912
  const r = await fetch("https://api.heigit.org/openrouteservice/v2/matrix/driving-car", {
    method: "POST",
    headers: { Authorization: key, "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const d = await r.json().catch(() => ({}));
  return { r, d };
}

async function handler(req) {
  if (req.method !== "POST") return json({ error: "Alleen POST is toegestaan." }, 405);
  const pw = process.env.APP_PASSWORD;
  if (pw && req.headers.get("x-app-password") !== pw) return json({ error: "Wachtwoord vereist." }, 401);
  const key = process.env.ORS_API_KEY;
  if (!key) return json({ error: "Geen ORS_API_KEY ingesteld in Azure. Maak een gratis sleutel aan op openrouteservice.org en zet die in de app-instellingen." }, 500);

  let b;
  try { b = await req.json(); } catch { return json({ error: "Ongeldig verzoek." }, 400); }
  const locs = Array.isArray(b?.locations) ? b.locations : [];
  const okLoc = (p) => Array.isArray(p) && p.length === 2 && p.every((v) => typeof v === "number" && isFinite(v)) && p[0] > -180 && p[0] < 180 && p[1] > -90 && p[1] < 90;
  if (!locs.length || locs.length > MAX_LOCATIONS || !locs.every(okLoc)) return json({ error: "Ongeldige locaties." }, 400);
  const idx = (a) => Array.isArray(a) && a.every((i) => Number.isInteger(i) && i >= 0 && i < locs.length) ? a : undefined;
  const sources = idx(b.sources), destinations = idx(b.destinations);
  if ((sources ? sources.length : locs.length) * (destinations ? destinations.length : locs.length) > 3500)
    return json({ error: "Te veel combinaties in één aanvraag." }, 400);

  const body = { locations: locs, sources, destinations, metrics: ["distance", "duration"], units: "km" };
  for (let attempt = 0; ; attempt++) {
    try {
      const { r, d } = await callORS(body, key);
      if (r.ok) return json({ durations: d.durations, distances: d.distances });
      const msg = typeof d?.error === "string" ? d.error : d?.error?.message || `OpenRouteService gaf fout ${r.status}`;
      if (!RETRYABLE.has(r.status) || attempt === 1) return json({ error: msg, status: r.status }, r.status === 429 ? 429 : 502);
    } catch (e) {
      const timedOut = e?.name === "TimeoutError" || e?.name === "AbortError";
      if (attempt === 1) return json({ error: timedOut ? "OpenRouteService antwoordde niet op tijd." : "OpenRouteService is niet bereikbaar." }, 502);
    }
    await wait(RETRY_DELAY_MS); // eerste poging mislukt met een tijdelijke fout: één keer opnieuw
  }
}

app.http("reistijden", { methods: ["POST"], authLevel: "anonymous", handler });
