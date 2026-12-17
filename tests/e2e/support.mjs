// Gedeelde hulpmiddelen voor de browsertests.
import { withSet } from "../engine/lib.mjs";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as XLSX from "xlsx";

const here = path.dirname(fileURLToPath(import.meta.url));
const XLSX_JS = path.join(here, "..", "node_modules", "xlsx", "dist", "xlsx.full.min.js");

/* Deze browsertests draaien tegen de ECHTE app in een echte browser (geen gemockte klok zoals
   tests/engine/lib.mjs voor de motor-tests heeft): de motor hanteert voor VANDAAG een ondergrens
   op basis van de echte kloktijd (nowFloor() in js/02-planning-engine.js). Een testdag die als
   vaste kalenderdatum in een spec-bestand staat, wordt op een gegeven moment zelf "vandaag" en
   schiet dan plotseling in die beperking — met veel minder geplande bezoeken dan de test verwacht
   (gebeurde op 2026-12-17 zelf). addDaysStr(n) geeft een datum die altijd "n" dagen na de echte
   huidige datum ligt, dus nooit "vandaag" wordt. Gebruik dit voor een testdag die GEEN "vandaag"-
   gedrag hoeft te testen. Voor een test die juist "vandaag" test (de geen-verleden*-tests), gebruik
   todayStr() — die geeft altijd de echte huidige datum, ongeacht wanneer de test draait. */
export function addDaysStr(n) {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return d.toISOString().slice(0, 10);
}
export function todayStr() {
  return new Date().toISOString().slice(0, 10);
}

/* Testset als planningsstatus, zonder planning (de test laat de app zelf plannen).
   De testset zelf heeft een vaste kalenderdatum ingebakken; T_build() schuift die (via opts.date)
   op naar de hier opgegeven "date", zodat de testdag van de browsertest nooit afhankelijk is van de
   ingebakken datum in de testset (zie de toelichting bij T_build() in tests/engine/helpers.js). */
export function seedState(name, date, settings) {
  const E = withSet(name, { date, ...(settings ? { settings } : {}) });
  return E.call("T_state", date);
}

/* Server leegmaken en een planningsstatus klaarzetten */
export async function resetServer(request, state) {
  await request.post("/__test/reset");
  if (state) {
    const r = await request.put("/api/state", { data: { data: state, version: 0 } });
    if (!r.ok()) throw new Error("Klaarzetten mislukt: " + (await r.text()));
  }
}

/* Externe bronnen afvangen: Excel-lezer lokaal serveren, lettertypen overslaan. Zo is de test niet afhankelijk van internet. */
export async function offline(page, date) {
  await page.route("https://cdnjs.cloudflare.com/**/xlsx.full.min.js", r => r.fulfill({ path: XLSX_JS, contentType: "text/javascript" }));
  await page.route(/fonts\.(googleapis|gstatic)\.com/, r => r.fulfill({ status: 200, body: "", contentType: "text/css" }));
  page.on("dialog", d => d.accept());
  if (date) await page.addInitScript(d => { try { sessionStorage.setItem("wasroute.date", d) } catch (e) {} }, date);
}

/* Wachten tot de app geladen is en op de server is opgeslagen */
export async function openApp(page, date) {
  await offline(page, date);
  await page.goto("/");
  await page.waitForFunction(() => typeof SYNC_READY !== "undefined" && SYNC_READY === true, null, { timeout: 15000 });
}

/* Sommige tests importeren een ECHT Excel-bestand via het scherm (de "Datum"/"Datum september"-kolom
   staat in die vaste testbestanden ingebakken, net als in de JSON-testsets — zie de toelichting bij
   T_build()). Deze functie schuift die kolom op naar de opgegeven datum en schrijft een tijdelijke
   kopie, zodat de test nooit afhankelijk is van de ingebakken datum in het Excel-bestand zelf. */
export function xlsxWithDate(srcPath, date) {
  const wb = XLSX.read(fs.readFileSync(srcPath), { type: "buffer", cellDates: true });
  const sheetName = wb.SheetNames[0];
  const ws = wb.Sheets[sheetName];
  const rows = XLSX.utils.sheet_to_json(ws, { header: 1, raw: false, cellDates: true });
  const header = rows[0];
  const col = header.findIndex(h => typeof h === "string" && /atum/i.test(h));
  if (col === -1) throw new Error(`Geen datumkolom gevonden in ${srcPath}`);
  const colLetter = XLSX.utils.encode_col(col);
  const target = new Date(date + "T00:00:00");
  for (let r = 1; r < rows.length; r++) {
    const addr = colLetter + (r + 1);
    if (ws[addr] == null) continue;
    ws[addr] = { t: "d", v: target, z: ws[addr].z };
  }
  const outPath = path.join(os.tmpdir(), `wasroute-${path.basename(srcPath, ".xlsx")}-${date}-${process.pid}-${Math.random().toString(36).slice(2, 8)}.xlsx`);
  fs.writeFileSync(outPath, XLSX.write(wb, { type: "buffer", bookType: "xlsx", cellDates: true }));
  return outPath;
}

/* Lezen van de planning zoals de app hem in het geheugen heeft */
export const routes = (page, date) => page.evaluate(d => { const P = D.plans[d] || { routes: {} }; return JSON.parse(JSON.stringify(P.routes)) }, date);
export const workerOf = async (page, date, id) => { const R = await routes(page, date); return Object.keys(R).find(w => R[w].includes(id)) || null };
/* Wacht tot alle wijzigingen naar de server zijn gestuurd */
export const synced = page => page.waitForFunction(() => typeof PUSH_P !== 'undefined' && !PUSH_P && !PUSH_DIRTY, null, { timeout: 15000 });
