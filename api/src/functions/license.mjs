// Wasroute Planner - huidige licentie/staffel-stand.
// Opslag: zelfde Table Storage als functions/state.mjs ("plannerstate"), alleen gelezen.
//
// GET /api/license -> { tier, limieten: { <sleutel>: { aantal, limiet, vol } } }
//
// Geen LICENSE_LIMITS ingesteld -> { tier, limieten: {} }. Bedoeld voor een teller in de Beheer-UI
// ("8 van de 10 medewerkers gebruikt"), zodat een planner het ziet vóórdat een opslag wordt geweigerd
// (zie de 422-afhandeling in state.mjs).

import { app } from "@azure/functions";
import { TableClient } from "@azure/data-tables";
import { licentieStatus } from "../lib/license.mjs";

const TABLE = "plannerstate";
const PK = "planner";
const META = "meta";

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

const chunkKey = (i) => "c" + String(i).padStart(4, "0");

async function readChunks(t, count) {
  const parts = await Promise.all(
    Array.from({ length: count }, (_, i) => t.getEntity(PK, chunkKey(i)).then((e) => e.d || ""))
  );
  return parts.join("");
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

  let data = {};
  try {
    const meta = await t.getEntity(PK, META);
    data = JSON.parse(await readChunks(t, Number(meta.chunks || 0)));
  } catch (e) {
    if (e.statusCode !== 404) return json({ error: "Kon de planning niet lezen." }, 502);
    // 404 = nog geen planning opgeslagen -> data blijft {}, alle tellingen worden dan 0.
  }

  return json(licentieStatus(data), 200);
}

app.http("license", { route: "license", methods: ["GET"], authLevel: "anonymous", handler });
