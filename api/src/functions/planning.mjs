// Wasroute Planner - gedeelde planning voor de medewerker-app.
// Opslag: Azure Blob Storage (container "wasroute"), geen eigen database nodig.
//
// Sleutels:
//   token/<token>            -> { wid, name }       persoonlijke link van een medewerker
//   route/<wid>/<datum>      -> rit zoals de planner hem publiceerde
//   status/<datum>/<jobId>   -> { st: "done"|"issue", at, reason, note, wid, name,
//                                 ondertekend?: true|false,   (alleen bij st:"done": is er getekend?)
//                                 signature?: { id, naam, at, tz, tekst, img, werkbon, opdrachtId, versie } }
//                                 (signature alleen bij st:"done" én ondertekend:true. Een monteur kan ook
//                                 "Gereed melden (niet ondertekend)" kiezen met een reden (zie REDENEN_GEEN_HANDTEKENING
//                                 hieronder) — dan ondertekend:false en geen signature, maar wel reason/note.
//                                 "versie" is een bevroren momentopname van de afspraak zoals die er bij het
//                                 ondertekenen uitzag (uit de gepubliceerde route gehaald, niet van de client
//                                 vertrouwd), zodat een latere wijziging van de opdracht niet verandert wat er
//                                 feitelijk ondertekend is. Zie /melding hieronder voor de drie manieren waarop
//                                 een "done"-melding binnenkomt: ondertekend, niet ondertekend, of alleen een
//                                 notitie bijwerken op een al gereed gemelde afspraak.)
//   sig/<datum>/<jobId>/<id> -> permanent bewaarde ondertekening (zelfde vorm als signature hierboven, met id).
//                                 Nooit overschreven of verwijderd (behalve door /opschonen): zo blijft de
//                                 geschiedenis van alle eerdere ondertekeningen van een opdracht bewaard, ook als
//                                 er later opnieuw ondertekend wordt. status/<datum>/<jobId>.signature wijst altijd
//                                 naar de MEEST RECENTE hiervan; oudere zijn alleen via /api/handtekening te zien.
//   msg/<wid>/<id>           -> bericht { id, wid, from: "planner"|"worker", text, urgent, date, ref, at, readAt, name }
//   pod/<datum>/<jobId>/...  -> foto's die een medewerker bij een klus uploadde
//   branding/logo             -> bedrijfslogo voor in de e-mailbevestiging (zie /api/logo)
//
// Endpoints:
//   POST /api/publiceer      planner: ritten en links opslaan          (APP_PASSWORD)
//   GET  /api/status?date=   planner: gereed- en probleemmeldingen      (APP_PASSWORD)
//   GET  /api/status?from=&to=  planner: alle meldingen in een periode (APP_PASSWORD)
//   GET  /api/mijn-planning?t=<token>&date=   medewerker: eigen rit
//   POST /api/melding        medewerker, drie vormen voor st:"done":
//                              { t, date, jobId, st:"done", note, signature: { name, img, tz } }        (ondertekend)
//                              { t, date, jobId, st:"done", reason, note, skipHandtekening:true }        (niet ondertekend, reason verplicht
//                                                                                                         uit REDENEN_GEEN_HANDTEKENING; note
//                                                                                                         verplicht als reason "Anders" is)
//                              { t, date, jobId, st:"done", note, noteOnly:true }                        (alleen notitie bijwerken op een
//                                                                                                         al gereed gemelde afspraak; laat
//                                                                                                         ondertekend/signature/reason ongemoeid)
//                            { t, date, jobId, st:"issue"|"open", reason, note }   (ongewijzigd)
//   GET  /api/handtekening?date=&jobId=&lijst=1   planner: lijst eerdere ondertekeningen (APP_PASSWORD)
//   GET  /api/handtekening?date=&jobId=&id=<id>   planner: één eerdere ondertekening ophalen (APP_PASSWORD)
//   GET  /api/werkbon?date=&jobId=   planner: werkbon als PDF downloaden (klant-/opdrachtgegevens,
//                             uitgevoerde werkzaamheden, opmerkingen en de (huidige) ondertekening of de
//                             reden waarom er niet ondertekend is)                       (APP_PASSWORD)
//   GET  /api/berichten              planner: alle berichten (30 dagen)       (APP_PASSWORD)
//   GET  /api/berichten?t=<token>    medewerker: eigen berichten
//   POST /api/berichten  { action: "send", wids, text, urgent, date, ref }   planner      (APP_PASSWORD)
//                        { action: "seen", items: [{ wid, id }] }            planner      (APP_PASSWORD)
//                        { action: "wis", van, tot }   planner: berichten van die datums verwijderen (APP_PASSWORD)
//                        { t, action: "read", ids }                          medewerker
//                        { t, action: "reply", text, ref }                   medewerker
//   GET  /api/beheerpw       planner: checkt BEHEER_WACHTWOORD (apart, optioneel wachtwoord dat het
//                             Beheer-menu verbergt voor planners die het niet kennen)
//   POST /api/opschonen      planner: alle medewerker-app-data wissen (token/route/status/msg/pod/sig)
//                             (APP_PASSWORD) — gebruikt bij back-up terugzetten/voorbeelddata herstellen
//   POST /api/logo            planner: bedrijfslogo uploaden (of { action: "wis" })      (APP_PASSWORD)
//   GET  /api/logo             iedereen: logo-afbeelding ophalen (publiek, voor in e-mails)

import { app } from "@azure/functions";
import { getStore } from "../lib/store.mjs";
import PDFDocument from "pdfkit";

const json = (data, status = 200) => ({
  status,
  headers: { "cache-control": "no-store" },
  jsonBody: data,
});

const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s || "");
const isToken = (s) => /^[a-z0-9]{16,64}$/i.test(s || "");
const isId = (s) => /^[\w-]{1,64}$/.test(s || "");
const plannerOk = (req) => {
  const pw = process.env.APP_PASSWORD;
  return !pw || req.headers.get("x-app-password") === pw;
};
// Los, optioneel tweede wachtwoord dat alleen het Beheer-menu ontgrendelt (verbergen voor planners
// die alleen het app-wachtwoord kennen). Zonder BEHEER_WACHTWOORD blijft Beheer voor iedereen zichtbaar,
// zoals vóór deze functie.
// Vaste akkoordtekst voor de handtekening bij "gereed melden" (niet door de client te wijzigen —
// zie /melding hieronder, dat deze tekst zelf vastlegt in plaats van die van de client over te nemen).
const AKKOORDTEKST = "Met mijn handtekening bevestig ik dat de op deze werkbon vermelde werkzaamheden en eventuele opmerkingen met mij zijn doorgenomen.";
// Toegestane redenen om gereed te melden ZONDER handtekening (zie /melding: skipHandtekening). Bij "Anders"
// is een toelichting (note) verplicht.
const REDENEN_GEEN_HANDTEKENING = ["Klant niet aanwezig", "Klant weigert te tekenen", "Geen bevoegde contactpersoon aanwezig", "Anders"];
const newSigId = () => Date.now().toString(36).padStart(9, "0") + "-" + Math.random().toString(36).slice(2, 8);
const beheerActief = () => !!process.env.BEHEER_WACHTWOORD;
const beheerOk = (req) => {
  const pw = process.env.BEHEER_WACHTWOORD;
  return !pw || req.headers.get("x-beheer-password") === pw;
};

// ---- Werkbon als PDF (zie /api/werkbon) ----
function fmtDatumTijd(iso) {
  try {
    return new Date(iso).toLocaleString("nl-NL", { day: "2-digit", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" }) + " uur";
  } catch {
    return iso || "";
  }
}

// w.werkzaamheden: één of meer { type, vehicle, notes (opdracht-instructie van de planner),
// status:'done'|'issue'|'open', opmerking (notitie van de monteur bij gereed melden), ondertekend,
// reason, signature }. Bij precies één werkzaamheid die gereed gemeld is (het gewone, bestaande
// geval) blijft de opmaak exact zoals voorheen: een aparte Opmerkingen-box en één Ondertekening-box.
// Bij meerdere werkzaamheden (één bezoek in één keer, of deels gereed gemeld) komt per werkzaamheid
// de eigen opmerking/ondertekening inline te staan, met een "Nog niet uitgevoerd"-blok voor wat nog
// open staat of als probleem gemeld is — zie "bundel gereed melden" in medewerker.html.
async function werkbonPdf(w) {
  const doc = new PDFDocument({ size: "A4", margin: 48 });
  const chunks = [];
  doc.on("data", (c) => chunks.push(c));
  const donePromise = new Promise((resolve, reject) => {
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
  });

  const RUST = "#9C4221", GRAY = "#6B7280", DARK = "#111827", BORDER = "#E5E7EB", SOFT = "#374151";
  const left = doc.page.margins.left;
  const W = doc.page.width - doc.page.margins.left - doc.page.margins.right;

  const items = w.werkzaamheden || [];
  const klaar = items.filter((i) => i.status === "done");
  const nogNiet = items.filter((i) => i.status !== "done");
  const enkelvoudig = items.length === 1 && klaar.length === 1;
  // Eén gedeelde ondertekening tonen onderaan kan alleen als alle gereed gemelde werkzaamheden op
  // precies dezelfde manier zijn afgerond (dezelfde handtekening, of dezelfde reden zonder handtekening)
  // — dat is het gewone geval na "Alles gereed melden". Let op: elke /melding-aanroep legt zijn eigen
  // signature.id/at vast (ook al stuurt de client voor elke werkzaamheid in de bundel dezelfde tekening
  // mee), dus vergelijk op de daadwerkelijke tekening (naam + afbeelding) en niet op dat server-id.
  // Lopen de handtekeningen echt uiteen (bijvoorbeeld omdat elke werkzaamheid apart en door een andere
  // persoon is afgetekend), dan komt het per item te staan.
  const sigKey = (i) => (i.ondertekend ? "s:" + (i.signature?.naam || "") + "|" + (i.signature?.img || "") : "n:" + (i.reason || ""));
  const gedeeld = klaar.length > 0 && klaar.every((i) => sigKey(i) === sigKey(klaar[0])) ? klaar[0] : null;

  // Koptekst
  doc.font("Helvetica-Bold").fontSize(18).fillColor(RUST).text("i-Service", left, doc.y);
  doc.font("Helvetica").fontSize(9).fillColor(GRAY).text("Servicedienst Planner", left, doc.y);
  doc.font("Helvetica-Bold").fontSize(18).fillColor(DARK).text("Werkbon", left, doc.page.margins.top, { width: W, align: "right" });
  doc.font("Helvetica").fontSize(9).fillColor(GRAY).text(w.werkbonnummer || "-", left, doc.y, { width: W, align: "right" });

  doc.moveDown(1.2);
  doc.moveTo(left, doc.y).lineTo(left + W, doc.y).lineWidth(1).strokeColor(BORDER).stroke();
  doc.moveDown(1);

  // Klant- en opdrachtgegevens, twee kolommen
  const gap = 24, colW = (W - gap) / 2, topY = doc.y;
  doc.font("Helvetica-Bold").fontSize(9).fillColor(GRAY).text("KLANTGEGEVENS", left, topY, { width: colW, characterSpacing: 0.4 });
  doc.font("Helvetica-Bold").fontSize(11).fillColor(DARK).text(w.klant || "-", left, doc.y, { width: colW });
  if (w.contactpersoon && w.contactpersoon !== w.klant) doc.font("Helvetica").fontSize(10).fillColor(SOFT).text(w.contactpersoon, left, doc.y, { width: colW });
  doc.font("Helvetica").fontSize(10).fillColor(SOFT).text([w.adres, [w.postcode, w.stad].filter(Boolean).join(" ")].filter(Boolean).join("\n"), left, doc.y, { width: colW });
  if (w.telefoon) doc.text(w.telefoon, left, doc.y, { width: colW });
  const leftBottom = doc.y;

  const rightX = left + colW + gap;
  doc.font("Helvetica-Bold").fontSize(9).fillColor(GRAY).text("OPDRACHTGEGEVENS", rightX, topY, { width: colW, characterSpacing: 0.4 });
  if (enkelvoudig) {
    const only = items[0];
    doc.font("Helvetica").fontSize(10).fillColor(SOFT).text([only.type, only.vehicle].filter(Boolean).join(" — ") || "-", rightX, doc.y, { width: colW });
    doc.text("Uitgevoerd door " + (w.medewerker || "-"), rightX, doc.y, { width: colW });
    doc.text([fmtDatumTijd(w.datum), w.planTekst].filter(Boolean).join(", ") || "-", rightX, doc.y, { width: colW });
  } else {
    doc.font("Helvetica").fontSize(10).fillColor(SOFT).text(`${items.length} werkzaamheden op dit bezoek`, rightX, doc.y, { width: colW });
    doc.text("Uitgevoerd door " + (w.medewerker || "-"), rightX, doc.y, { width: colW });
    doc.text(fmtDatumTijd(w.datum), rightX, doc.y, { width: colW });
  }
  const rightBottom = doc.y;

  doc.x = left;
  doc.y = Math.max(leftBottom, rightBottom) + 20;

  // Uitgevoerde werkzaamheden
  doc.font("Helvetica-Bold").fontSize(12).fillColor(DARK).text("Uitgevoerde werkzaamheden", left, doc.y, { width: W });
  doc.moveDown(0.4);
  if (!klaar.length) {
    doc.font("Helvetica").fontSize(10).fillColor(SOFT).text("Nog geen van de werkzaamheden is gereed gemeld.", left, doc.y, { width: W });
  }
  for (const i of klaar) {
    doc.font("Helvetica").fontSize(10).fillColor(SOFT).text("• " + ([i.type, i.vehicle].filter(Boolean).join(" — ") || "-"), left, doc.y, { width: W });
    if (i.notes) doc.font("Helvetica").fontSize(9).fillColor(GRAY).text("   " + i.notes, left, doc.y, { width: W });
    if (!enkelvoudig) {
      if (i.opmerking) doc.font("Helvetica-Oblique").fontSize(9).fillColor(SOFT).text("   Opmerking: " + i.opmerking, left, doc.y, { width: W });
      if (!gedeeld) {
        const regel = i.ondertekend ? `Ondertekend door ${i.signature?.naam || "-"}, ${fmtDatumTijd(i.signature?.at)}` : "Niet ondertekend" + (i.reason ? ": " + i.reason : "");
        doc.font("Helvetica").fontSize(9).fillColor(GRAY).text("   " + regel, left, doc.y, { width: W });
      }
    }
    doc.moveDown(0.3);
  }
  doc.moveDown(0.5);
  doc.x = left;

  // Nog niet uitgevoerd (bij een deels gereed gemeld bezoek)
  if (nogNiet.length) {
    doc.font("Helvetica-Bold").fontSize(12).fillColor(DARK).text("Nog niet uitgevoerd", left, doc.y, { width: W });
    doc.moveDown(0.4);
    for (const i of nogNiet) {
      const reden = i.status === "issue" ? i.reason || "probleem gemeld" : "nog niet gereed gemeld";
      doc.font("Helvetica-Bold").fontSize(10).fillColor("#92400E").text("• " + ([i.type, i.vehicle].filter(Boolean).join(" — ") || "-") + " — " + reden, left, doc.y, { width: W });
      if (i.opmerking) doc.font("Helvetica").fontSize(9).fillColor(GRAY).text("   " + i.opmerking, left, doc.y, { width: W });
      doc.moveDown(0.3);
    }
    doc.moveDown(0.5);
    doc.x = left;
  }

  // Opmerkingen (alleen bij één enkele werkzaamheid: de bekende aparte box van vóór deze functie)
  if (enkelvoudig) {
    doc.font("Helvetica-Bold").fontSize(12).fillColor(DARK).text("Opmerkingen", left, doc.y, { width: W });
    doc.moveDown(0.4);
    const opm = klaar[0].opmerking || "Geen opmerkingen genoteerd.";
    const opmH = doc.heightOfString(opm, { width: W - 32 });
    const opmBoxY = doc.y;
    doc.roundedRect(left, opmBoxY, W, opmH + 32, 8).strokeColor(BORDER).lineWidth(1).stroke();
    doc.font("Helvetica").fontSize(10).fillColor(SOFT).text(opm, left + 16, opmBoxY + 16, { width: W - 32 });
    doc.y = opmBoxY + opmH + 32 + 20;
    doc.x = left;
  }

  // Ondertekening (gedeeld voor alle werkzaamheden samen, zie "gedeeld" hierboven)
  if (gedeeld) {
    doc.font("Helvetica-Bold").fontSize(12).fillColor(DARK).text("Ondertekening", left, doc.y, { width: W });
    doc.moveDown(0.4);
    const boxY = doc.y, boxPad = 20;
    const innerH = gedeeld.ondertekend && gedeeld.signature ? 100 : 60;
    const boxH = innerH + boxPad * 2;
    doc.roundedRect(left, boxY, W, boxH, 10).strokeColor(BORDER).lineWidth(1).stroke();

    if (gedeeld.ondertekend && gedeeld.signature) {
      const imgX = left + boxPad, imgY = boxY + boxPad, imgW = 200, textX = imgX + imgW + 20, textW = W - boxPad * 2 - imgW - 20;
      const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(gedeeld.signature.img || "");
      if (m) doc.image(Buffer.from(m[1], "base64"), imgX, imgY, { fit: [imgW, 70] });
      doc.font("Helvetica").fontSize(9).fillColor(GRAY).text("ONDERTEKEND DOOR", textX, imgY, { width: textW, characterSpacing: 0.4 });
      doc.font("Helvetica-Bold").fontSize(11).fillColor(DARK).text(gedeeld.signature.naam || "-", textX, doc.y, { width: textW });
      doc.font("Helvetica").fontSize(9).fillColor(GRAY).text(fmtDatumTijd(gedeeld.signature.at), textX, doc.y, { width: textW });
      doc.font("Helvetica-Oblique").fontSize(8).fillColor("#9CA3AF").text(gedeeld.signature.tekst || "", left + boxPad, imgY + 80, { width: W - boxPad * 2 });
    } else {
      doc.font("Helvetica-Bold").fontSize(11).fillColor("#92400E").text("Niet ondertekend" + (gedeeld.reason ? ": " + gedeeld.reason : ""), left + boxPad, boxY + boxPad, { width: W - boxPad * 2 });
    }
    doc.y = boxY + boxH + 24;
    doc.x = left;
  }

  // Voettekst
  doc.font("Helvetica").fontSize(8).fillColor("#9CA3AF").text(
    `Gegenereerd door i-Service · Servicedienst Planner · ${new Date().toLocaleString("nl-NL")}`,
    left,
    Math.max(doc.y, doc.page.height - doc.page.margins.bottom - 20),
    { width: W }
  );

  doc.end();
  return donePromise;
}

async function worker(store, token) {
  if (!isToken(token)) return null;
  return store.get(`token/${token}`, { type: "json" });
}

async function statusesFor(store, date, onlyIds) {
  const { blobs } = await store.list({ prefix: `status/${date}/` });
  const out = {};
  await Promise.all(
    blobs.map(async (b) => {
      const id = b.key.split("/").pop();
      if (onlyIds && !onlyIds.has(id)) return;
      const v = await store.get(b.key, { type: "json" });
      if (v) out[id] = v;
    })
  );
  return out;
}

const KEEP_DAYS = 30;
const newMsgId = () => Date.now().toString(36).padStart(9, "0") + "-" + Math.random().toString(36).slice(2, 8);
const msgTime = (id) => parseInt(String(id).split("-")[0], 36) || 0;
const cleanText = (t, n) => String(t || "").replace(/\r/g, "").trim().slice(0, n);

async function messagesFor(store, prefix) {
  const { blobs } = await store.list({ prefix });
  const cutoff = Date.now() - KEEP_DAYS * 864e5;
  const out = [];
  await Promise.all(
    blobs.map(async (b) => {
      const id = b.key.split("/").pop();
      if (msgTime(id) < cutoff) { await store.delete(b.key); return; }
      const v = await store.get(b.key, { type: "json" });
      if (v) out.push(v);
    })
  );
  return out.sort((a, b) => String(a.at).localeCompare(String(b.at)));
}

async function handler(req) {
  const url = new URL(req.url);
  const path = url.pathname;
  const store = getStore({ name: "wasroute", consistency: "strong" });

  try {
    // ---- planner: Beheer-wachtwoord controleren (zonder wachtwoord in de header: alleen checken of er
    // überhaupt een BEHEER_WACHTWOORD is ingesteld, zodat de app weet of ze het Beheer-menu moet verbergen) ----
    if (path.endsWith("/beheerpw")) {
      if (req.method !== "GET") return json({ error: "Alleen GET is toegestaan." }, 405);
      if (!beheerActief()) return json({ actief: false, ok: true });
      if (!req.headers.get("x-beheer-password")) return json({ actief: true, ok: false }, 401);
      if (!beheerOk(req)) return json({ actief: true, ok: false, error: "Wachtwoord klopt niet." }, 401);
      return json({ actief: true, ok: true });
    }

    // ---- planner: publiceren ----
    if (path.endsWith("/publiceer")) {
      if (req.method !== "POST") return json({ error: "Alleen POST is toegestaan." }, 405);
      if (!plannerOk(req)) return json({ error: "Wachtwoord vereist." }, 401);
      const body = await req.json();
      for (const t of body.tokens || []) {
        if (isToken(t.token) && isId(t.wid)) {
          await store.setJSON(`token/${t.token}`, { wid: t.wid, name: String(t.name || "").slice(0, 80) });
        }
      }
      for (const t of body.revoke || []) if (isToken(t)) await store.delete(`token/${t}`);
      let n = 0;
      for (const day of body.days || []) {
        if (!isDate(day.date)) continue;
        for (const r of day.routes || []) {
          if (!r || !r.worker || !isId(r.worker.id)) continue;
          await store.setJSON(`route/${r.worker.id}/${day.date}`, r);
          n++;
        }
      }
      return json({ ok: true, routes: n });
    }

    // ---- planner: meldingen ophalen ----
    if (path.endsWith("/status")) {
      if (!plannerOk(req)) return json({ error: "Wachtwoord vereist." }, 401);
      const from = url.searchParams.get("from"), to = url.searchParams.get("to");
      if (isDate(from) && isDate(to)) {
        // alle meldingen in een periode (bijv. een maand), gegroepeerd per datum
        const { blobs } = await store.list({ prefix: "status/" });
        const byDate = {};
        await Promise.all(blobs.map(async (b) => {
          const [, d, id] = b.key.split("/");
          if (!isDate(d) || d < from || d > to) return;
          const v = await store.get(b.key, { type: "json" });
          if (v) (byDate[d] = byDate[d] || {})[id] = v;
        }));
        return json({ from, to, byDate });
      }
      const date = url.searchParams.get("date");
      if (!isDate(date)) return json({ error: "Ongeldige datum." }, 400);
      return json({ date, status: await statusesFor(store, date) });
    }

    // ---- medewerker: eigen rit ----
    if (path.endsWith("/mijn-planning")) {
      const who = await worker(store, url.searchParams.get("t"));
      if (!who) return json({ error: "Deze link is nog niet actief of niet meer geldig. Vraag de planner om de planning te publiceren of om een nieuwe link." }, 401);
      const date = url.searchParams.get("date");
      if (!isDate(date)) return json({ error: "Ongeldige datum." }, 400);
      const route = await store.get(`route/${who.wid}/${date}`, { type: "json" });
      const { blobs } = await store.list({ prefix: `route/${who.wid}/` });
      const dates = blobs.map((b) => b.key.split("/").pop()).filter(isDate).sort();
      const ids = new Set((route?.visits || []).flatMap((v) => (v.jobs || []).map((j) => j.id)));
      const status = ids.size ? await statusesFor(store, date, ids) : {};
      return json({ name: who.name, date, route: route || null, dates, status });
    }

    // ---- foto bij oplevering (proof of delivery) ----
    // POST: medewerker stuurt { t, date, jobId, image: "data:image/jpeg;base64,..." } voor een eigen afspraak
    // GET:  planner haalt de foto op: ?date=&jobId=  (APP_PASSWORD)
    if (path.endsWith("/foto")) {
      if (req.method === "POST") {
        const b = await req.json();
        // planner: foto's wissen binnen een datumbereik (van t/m tot; bij archiveren één dag)
        if (b.action === "wis") {
          if (!plannerOk(req)) return json({ error: "Wachtwoord klopt niet." }, 401);
          const van = b.van || b.date;
          const tot = b.tot || b.date;
          if (!isDate(van) || !isDate(tot) || van > tot) return json({ error: "Ongeldig datumbereik." }, 400);
          let n = 0;
          for (const f of (await store.list({ prefix: "pod/" })).blobs || []) {
            const dag = f.key.split("/")[1] || "";
            if (dag < van || dag > tot) continue;
            await store.delete(f.key);
            n++;
          }
          return json({ ok: true, verwijderd: n });
        }
        const who = await worker(store, b.t);
        if (!who) return json({ error: "Deze link is niet (meer) geldig." }, 401);
        if (!isDate(b.date) || !isId(b.jobId)) return json({ error: "Ongeldige foto." }, 400);
        const route = await store.get(`route/${who.wid}/${b.date}`, { type: "json" });
        const mine = (route?.visits || []).some((v) => (v.jobs || []).some((j) => j.id === b.jobId));
        if (!mine) return json({ error: "Deze afspraak staat niet (meer) in jouw planning." }, 403);
        const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(String(b.image || ""));
        if (!m) return json({ error: "Alleen JPEG-foto's." }, 400);
        const buf = Buffer.from(m[1], "base64");
        if (buf.length > 1_500_000) return json({ error: "Foto is te groot." }, 413);
        const bestaand = (await store.list({ prefix: `pod/${b.date}/${b.jobId}/` })).blobs || [];
        if (bestaand.length >= 8) return json({ error: "Maximaal 8 foto's per afspraak." }, 409);
        await store.setRaw(`pod/${b.date}/${b.jobId}/${Date.now()}.jpg`, buf, "image/jpeg");
        return json({ ok: true });
      }
      if (req.method === "GET") {
        if (!plannerOk(req)) return json({ error: "Wachtwoord klopt niet." }, 401);
        const date = url.searchParams.get("date");
        const jobId = url.searchParams.get("jobId");
        if (!isDate(date) || !isId(jobId)) return json({ error: "Ongeldige aanvraag." }, 400);
        // lijst van foto's bij een afspraak (nieuwste laatst); oudere losse foto's tellen ook mee
        if (url.searchParams.get("lijst") === "1") {
          const blobs = (await store.list({ prefix: `pod/${date}/${jobId}/` })).blobs || [];
          const namen = blobs.map((x) => x.key.split("/").pop()).sort();
          if (await store.getRaw(`pod/${date}/${jobId}.jpg`)) namen.unshift("oud.jpg");
          return json({ fotos: namen });
        }
        // één foto ophalen: ?n=<naam uit de lijst>
        const n = url.searchParams.get("n") || "";
        if (!/^(oud|\d{10,16})\.jpg$/.test(n)) return json({ error: "Ongeldige foto." }, 400);
        const key = n === "oud.jpg" ? `pod/${date}/${jobId}.jpg` : `pod/${date}/${jobId}/${n}`;
        const f = await store.getRaw(key);
        if (!f) return json({ error: "Geen foto." }, 404);
        return { status: 200, headers: { "content-type": "image/jpeg", "cache-control": "no-store" }, body: f.buf };
      }
      return json({ error: "Alleen GET of POST." }, 405);
    }

    // ---- bedrijfslogo voor in de e-mailbevestiging ----
    // POST: planner uploadt { image: "data:image/png;base64,..." of image/jpeg }       (APP_PASSWORD)
    //       { action: "wis" } verwijdert het logo weer                                 (APP_PASSWORD)
    // GET:  publiek en ongeauthenticeerd — een e-mailclient laadt afbeeldingen zonder wachtwoord
    if (path.endsWith("/logo")) {
      if (req.method === "POST") {
        if (!plannerOk(req)) return json({ error: "Wachtwoord klopt niet." }, 401);
        const b = await req.json();
        if (b.action === "wis") {
          await store.delete("branding/logo");
          return json({ ok: true });
        }
        const m = /^data:(image\/png|image\/jpeg);base64,([A-Za-z0-9+/=]+)$/.exec(String(b.image || ""));
        if (!m) return json({ error: "Alleen PNG- of JPEG-afbeeldingen." }, 400);
        const buf = Buffer.from(m[2], "base64");
        if (buf.length > 400_000) return json({ error: "Logo is te groot (max. 400 KB)." }, 413);
        await store.setRaw("branding/logo", buf, m[1]);
        return json({ ok: true });
      }
      if (req.method === "GET") {
        const f = await store.getRaw("branding/logo");
        if (!f) return json({ error: "Geen logo ingesteld." }, 404);
        return { status: 200, headers: { "content-type": f.type || "image/png", "cache-control": "public, max-age=3600" }, body: f.buf };
      }
      return json({ error: "Alleen GET of POST." }, 405);
    }

    // ---- medewerker: gereed of probleem melden ----
    if (path.endsWith("/melding")) {
      if (req.method !== "POST") return json({ error: "Alleen POST is toegestaan." }, 405);
      const b = await req.json();
      const who = await worker(store, b.t);
      if (!who) return json({ error: "Deze link is niet (meer) geldig." }, 401);
      if (!isDate(b.date) || !isId(b.jobId)) return json({ error: "Ongeldige melding." }, 400);
      const route = await store.get(`route/${who.wid}/${b.date}`, { type: "json" });
      const mine = (route?.visits || []).some((v) => (v.jobs || []).some((j) => j.id === b.jobId));
      if (!mine) return json({ error: "Deze afspraak staat niet (meer) in jouw planning." }, 403);
      const key = `status/${b.date}/${b.jobId}`;
      if (b.st === "open") {
        await store.delete(key);
      } else {
        const st = b.st === "issue" ? "issue" : "done";
        const bestaand = st === "done" ? await store.get(key, { type: "json" }) : null;
        let signature, ondertekend, reason = String(b.reason || "").slice(0, 120), note = String(b.note || "").slice(0, 500);
        if (st === "done" && b.noteOnly && bestaand && bestaand.st === "done") {
          // Alleen de notitie bijwerken op een al gereed gemelde afspraak: ondertekend/signature/reason
          // van de bestaande melding blijven ongemoeid (interne notitie wijzigen vereist geen nieuwe
          // handtekening — zie medewerker.html: carHtml()/saveNoteOnly()).
          signature = bestaand.signature;
          ondertekend = bestaand.ondertekend;
          reason = bestaand.reason || "";
        } else if (st === "done" && b.skipHandtekening) {
          // Gereed melden zonder handtekening (klant niet aanwezig/weigert/geen bevoegde contactpersoon/anders).
          if (!REDENEN_GEEN_HANDTEKENING.includes(reason)) return json({ error: "Kies een geldige reden waarom er niet ondertekend is." }, 400);
          if (reason === "Anders" && !note.trim()) return json({ error: "Geef bij 'Anders' een toelichting." }, 400);
          ondertekend = false;
        } else if (st === "done") {
          // Handtekening (zie medewerker.html: doSign()/carHtml()).
          const sig = b.signature || {};
          const naam = String(sig.name || "").trim().slice(0, 120);
          const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(String(sig.img || ""));
          if (!naam) return json({ error: "Vul de naam van de ondertekenaar in." }, 400);
          if (!m) return json({ error: "Een handtekening is verplicht, tenzij je 'Gereed melden (niet ondertekend)' kiest." }, 400);
          const buf = Buffer.from(m[1], "base64");
          if (buf.length > 300_000) return json({ error: "Handtekening is te groot." }, 413);
          // Bevroren momentopname van de afspraak zoals gepubliceerd, zodat een latere wijziging
          // van de opdracht niet verandert wat er feitelijk ondertekend is.
          const vis = (route?.visits || []).find((v) => (v.jobs || []).some((j) => j.id === b.jobId));
          const jobSnap = vis?.jobs?.find((j) => j.id === b.jobId) || {};
          signature = {
            id: newSigId(),
            naam,
            at: new Date().toISOString(),
            tz: String(sig.tz || "").slice(0, 60),
            tekst: AKKOORDTEKST,
            img: `data:image/png;base64,${m[1]}`,
            werkbon: jobSnap.plate || "",
            opdrachtId: b.jobId,
            versie: {
              ...jobSnap,
              customer: vis?.customer || "",
              contact: vis?.contact || "",
              phone: vis?.phone || "",
              address: vis?.address || "",
              postcode: vis?.postcode || "",
              city: vis?.city || "",
            },
          };
          ondertekend = true;
          // Permanent (nooit overschreven) bewaren, zodat eerdere ondertekeningen historisch bewaard
          // blijven ook als deze afspraak later opnieuw wordt ondertekend.
          await store.setJSON(`sig/${b.date}/${b.jobId}/${signature.id}`, signature);
        }
        await store.setJSON(key, {
          st,
          at: new Date().toISOString(),
          reason,
          note,
          wid: who.wid,
          name: who.name,
          ...(st === "done" ? { ondertekend } : {}),
          ...(signature ? { signature } : {}),
        });
      }
      return json({ ok: true });
    }

    // ---- planner: eerdere ondertekeningen van een afspraak bekijken (geschiedenis) ----
    if (path.endsWith("/handtekening")) {
      if (req.method !== "GET") return json({ error: "Alleen GET is toegestaan." }, 405);
      if (!plannerOk(req)) return json({ error: "Wachtwoord vereist." }, 401);
      const date = url.searchParams.get("date"), jobId = url.searchParams.get("jobId");
      if (!isDate(date) || !isId(jobId)) return json({ error: "Ongeldige aanvraag." }, 400);
      if (url.searchParams.get("lijst") === "1") {
        const blobs = (await store.list({ prefix: `sig/${date}/${jobId}/` })).blobs || [];
        const items = (await Promise.all(blobs.map((b) => store.get(b.key, { type: "json" }))))
          .filter(Boolean).map((s) => ({ id: s.id, naam: s.naam, at: s.at }))
          .sort((a, b2) => String(a.at).localeCompare(String(b2.at)));
        return json({ items });
      }
      const id = url.searchParams.get("id");
      if (!id) return json({ error: "Ongeldige aanvraag." }, 400);
      const sig = await store.get(`sig/${date}/${jobId}/${id}`, { type: "json" });
      if (!sig) return json({ error: "Deze ondertekening bestaat niet (meer)." }, 404);
      return json({ signature: sig });
    }

    // ---- planner: werkbon als PDF downloaden (huidige stand: ondertekend of reden waarom niet) ----
    // ?jobId=<één> (bestaand) of ?jobIds=<kommagescheiden> (meerdere werkzaamheden van hetzelfde
    // bezoek in één werkbon, zie "Alles gereed melden" in medewerker.html). Minstens één ervan moet
    // gereed gemeld zijn; de rest mag nog open staan of als probleem gemeld zijn — die komen op de
    // werkbon onder "Nog niet uitgevoerd" te staan.
    if (path.endsWith("/werkbon")) {
      if (req.method !== "GET") return json({ error: "Alleen GET is toegestaan." }, 405);
      if (!plannerOk(req)) return json({ error: "Wachtwoord vereist." }, 401);
      const date = url.searchParams.get("date");
      const jobIds = (url.searchParams.get("jobIds") || url.searchParams.get("jobId") || "")
        .split(",").map((s) => s.trim()).filter(Boolean);
      if (!isDate(date) || !jobIds.length || !jobIds.every(isId)) return json({ error: "Ongeldige aanvraag." }, 400);

      const statuses = await Promise.all(jobIds.map((id) => store.get(`status/${date}/${id}`, { type: "json" })));
      if (!statuses.some((s) => s && s.st === "done")) return json({ error: "Nog geen van deze werkzaamheden is gereed gemeld." }, 404);

      // Gedeelde klant-/opdrachtgegevens: de bevroren "versie" van de eerste ondertekende werkzaamheid
      // die er een heeft, anders de live route van de eerste afspraak waarvoor die te vinden is — zelfde
      // val-terug-logica als voorheen bij één enkele afspraak.
      const routeCache = {};
      const routeFor = async (wid) => { if (wid && !(wid in routeCache)) routeCache[wid] = await store.get(`route/${wid}/${date}`, { type: "json" }); return routeCache[wid] || null; };
      let v = null;
      for (const s of statuses) if (s?.signature?.versie) { v = s.signature.versie; break; }
      for (let i = 0; i < jobIds.length && !v; i++) {
        const route = await routeFor(statuses[i]?.wid);
        const vis = (route?.visits || []).find((x) => (x.jobs || []).some((j) => j.id === jobIds[i]));
        const job = vis?.jobs?.find((j) => j.id === jobIds[i]);
        if (job) v = { ...job, customer: vis?.customer || "", contact: vis?.contact || "", phone: vis?.phone || "", address: vis?.address || "", postcode: vis?.postcode || "", city: vis?.city || "" };
      }
      v = v || {};

      const medewerkers = new Set();
      const werkzaamheden = await Promise.all(jobIds.map(async (id, i) => {
        const s = statuses[i];
        if (s?.name) medewerkers.add(s.name);
        const route = await routeFor(s?.wid);
        const vis = (route?.visits || []).find((x) => (x.jobs || []).some((j) => j.id === id));
        const job = vis?.jobs?.find((j) => j.id === id) || null;
        if (!s) return { type: job?.type || "", vehicle: job?.vehicle || "", notes: job?.notes || "", status: "open" };
        if (s.st === "issue") return { type: job?.type || "", vehicle: job?.vehicle || "", notes: job?.notes || "", status: "issue", reason: s.reason || "", opmerking: s.note || "" };
        const sig = s.signature || null, frozen = sig?.versie;
        return {
          type: frozen?.type || job?.type || "", vehicle: frozen?.vehicle || job?.vehicle || "", notes: frozen?.notes || job?.notes || "",
          status: "done", opmerking: s.note || "", ondertekend: s.ondertekend === true, reason: s.reason || "", signature: sig,
        };
      }));

      const buf = await werkbonPdf({
        werkbonnummer: v.plate || jobIds[0],
        klant: v.customer || v.contact || "-",
        contactpersoon: v.contact || "",
        adres: v.address || "",
        postcode: v.postcode || "",
        stad: v.city || "",
        telefoon: v.phone || "",
        planTekst: [v.start && v.end ? `${v.start}–${v.end}` : "", v.window ? `tijdvak klant ${v.window}` : ""].filter(Boolean).join(" · "),
        datum: date,
        medewerker: [...medewerkers].join(", "),
        werkzaamheden,
      });
      const naam = `Werkbon-${String(v.plate || jobIds.join("-")).replace(/[^\w-]+/g, "_")}.pdf`;
      return { status: 200, headers: { "content-type": "application/pdf", "content-disposition": `attachment; filename="${naam}"`, "cache-control": "no-store" }, body: buf };
    }

    // ---- berichten tussen planner en medewerkers ----
    if (path.endsWith("/berichten")) {
      if (req.method === "GET") {
        const t = url.searchParams.get("t");
        if (t) {
          const who = await worker(store, t);
          if (!who) return json({ error: "Deze link is niet (meer) geldig." }, 401);
          return json({ messages: await messagesFor(store, `msg/${who.wid}/`) });
        }
        if (!plannerOk(req)) return json({ error: "Wachtwoord vereist." }, 401);
        return json({ messages: await messagesFor(store, "msg/") });
      }
      if (req.method !== "POST") return json({ error: "Alleen GET en POST zijn toegestaan." }, 405);
      const b = await req.json();
      const now = new Date().toISOString();

      // planner: berichten wissen binnen een datumbereik (van t/m tot). Berichten vervallen sowieso
      // vanzelf na KEEP_DAYS dagen (zie messagesFor hierboven); dit is voor wie ze eerder of gericht
      // wil opruimen, net als "Foto's opschonen".
      if (b.action === "wis") {
        if (!plannerOk(req)) return json({ error: "Wachtwoord vereist." }, 401);
        const van = b.van, tot = b.tot;
        if (!isDate(van) || !isDate(tot) || van > tot) return json({ error: "Ongeldig datumbereik." }, 400);
        const { blobs } = await store.list({ prefix: "msg/" });
        let n = 0;
        for (const bl of blobs || []) {
          const m = await store.get(bl.key, { type: "json" });
          const dag = String((m && m.at) || "").slice(0, 10);
          if (!isDate(dag) || dag < van || dag > tot) continue;
          await store.delete(bl.key);
          n++;
        }
        return json({ ok: true, verwijderd: n });
      }

      if (b.t) {
        const who = await worker(store, b.t);
        if (!who) return json({ error: "Deze link is niet (meer) geldig." }, 401);
        if (b.action === "read") {
          for (const id of (b.ids || []).slice(0, 200)) {
            if (!isId(id)) continue;
            const key = `msg/${who.wid}/${id}`;
            const m = await store.get(key, { type: "json" });
            if (m && m.from === "planner" && !m.readAt) await store.setJSON(key, { ...m, readAt: now });
          }
          return json({ ok: true });
        }
        if (b.action === "reply") {
          const text = cleanText(b.text, 1000);
          if (!text) return json({ error: "Leeg bericht." }, 400);
          const id = newMsgId();
          const m = { id, wid: who.wid, name: who.name, from: "worker", text, at: now, readAt: null, ref: isId(b.ref) ? b.ref : "" };
          await store.setJSON(`msg/${who.wid}/${id}`, m);
          return json({ ok: true, message: m });
        }
        return json({ error: "Onbekende actie." }, 400);
      }

      if (!plannerOk(req)) return json({ error: "Wachtwoord vereist." }, 401);
      if (b.action === "send") {
        const text = cleanText(b.text, 1000);
        const wids = [...new Set((b.wids || []).filter(isId))].slice(0, 100);
        if (!text || !wids.length) return json({ error: "Kies een ontvanger en schrijf een bericht." }, 400);
        const sent = [];
        for (const wid of wids) {
          const id = newMsgId();
          const m = { id, wid, from: "planner", text, urgent: !!b.urgent, date: isDate(b.date) ? b.date : "", ref: cleanText(b.ref, 120), at: now, readAt: null };
          await store.setJSON(`msg/${wid}/${id}`, m);
          sent.push(m);
        }
        return json({ ok: true, messages: sent });
      }
      if (b.action === "seen") {
        for (const it of (b.items || []).slice(0, 300)) {
          if (!it || !isId(it.wid) || !isId(it.id)) continue;
          const key = `msg/${it.wid}/${it.id}`;
          const m = await store.get(key, { type: "json" });
          if (m && m.from === "worker" && !m.readAt) await store.setJSON(key, { ...m, readAt: now });
        }
        return json({ ok: true });
      }
      return json({ error: "Onbekende actie." }, 400);
    }

    // ---- planner: alles van de medewerker-app opschonen (bij "Back-up terugzetten"/"Voorbeelddata
    // herstellen" in Instellingen > Data) — anders blijven oude berichten, foto's, meldingen en
    // gepubliceerde ritten van vóór de back-up gewoon staan, want die leven los van de planning (D) die
    // /api/state beheert. Medewerkers zien pas weer iets nadat er opnieuw gepubliceerd is. ----
    if (path.endsWith("/opschonen")) {
      if (req.method !== "POST") return json({ error: "Alleen POST is toegestaan." }, 405);
      if (!plannerOk(req)) return json({ error: "Wachtwoord vereist." }, 401);
      let verwijderd = 0;
      for (const prefix of ["token/", "route/", "status/", "msg/", "pod/", "sig/"]) {
        const { blobs } = await store.list({ prefix });
        await Promise.all((blobs || []).map((b) => store.delete(b.key)));
        verwijderd += (blobs || []).length;
      }
      return json({ ok: true, verwijderd });
    }

    return json({ error: "Onbekende aanvraag." }, 404);
  } catch (e) {
    return json({ error: "Serverfout: " + (e?.message || String(e)) }, 500);
  }
}

for (const r of ["publiceer", "status", "mijn-planning", "melding", "handtekening", "werkbon", "berichten", "foto", "logo", "beheerpw", "opschonen"]) {
  app.http(`planning-${r}`, { route: r, methods: ["GET", "POST"], authLevel: "anonymous", handler });
}
