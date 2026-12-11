// Wasroute Planner - huidige licentie/staffel-stand.
// Opslag: zelfde Table Storage als functions/state.mjs ("plannerstate"), alleen gelezen.
//
// GET /api/license -> { tier, limieten: { <sleutel>: { aantal, limiet, vol } } }
//
// Geen LICENSE_LIMITS ingesteld -> { tier, limieten: {} }. Bedoeld voor een teller in de Beheer-UI
// ("8 van de 10 medewerkers gebruikt"), zodat een planner het ziet vóórdat een opslag wordt geweigerd
// (zie de 422-afhandeling in state.mjs).

import { app } from "@azure/functions";
import { licentieStatus } from "../lib/license.mjs";
import { readState } from "./state.mjs";

const json = (data, status = 200) => ({
  status,
  headers: { "cache-control": "no-store" },
  jsonBody: data,
});

async function handler(req) {
  const pw = process.env.APP_PASSWORD;
  if (pw && req.headers.get("x-app-password") !== pw) return json({ error: "Wachtwoord vereist." }, 401);

  // readState() (state.mjs) kent de huidige opslag-generatie van de stukken (zie de fix voor
  // gelijktijdige PUT's daar) — die logica hier dupliceren gaf eerder precies dat soort bugs.
  let data = {};
  try {
    const st = await readState();
    data = st.data || {};
  } catch (e) {
    return json({ error: "Kon de planning niet lezen." }, 502);
  }

  return json(licentieStatus(data), 200);
}

app.http("license", { route: "license", methods: ["GET"], authLevel: "anonymous", handler });
