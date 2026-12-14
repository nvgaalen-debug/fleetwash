// Wasroute Planner - herinneringsmail vóór een afspraak (uitbreiding op de bevestigingsmail uit
// email.mjs/planning.mjs). Draait als een Azure Functions timer-trigger (geen HTTP-verzoek, geen
// browser): elke 15 minuten wordt gekeken welke al-bevestigde afspraken binnenkort beginnen en nog
// geen herinnering kregen, en voor elke zo'n afspraak wordt er één verstuurd via dezelfde provider
// (Microsoft Graph of SMTP) als de gewone bevestigingsmail.
//
// Aan/uit en het aantal uren van tevoren staan bij Beheer > API koppelingen > E-mail > Instellingen
// (D.settings.email.reminderEnabled / .reminderHours), het sjabloon bij dezelfde pagina, tabblad
// Sjablonen ("Herinnering") — D.emailTemplates.reminder, met dezelfde tokens als de bevestigingsmail
// ({klant} {soort} {datum} {tijd} {adres} {bedrijf} {logo} {accent}).
//
// Hoe een afspraak "bevestigd" raakt: alleen een afspraak waarvoor ooit een bevestigingsmail is
// verstuurd (handmatig via Klantcommunicatie, of automatisch bij het aanmaken van de afspraak) komt
// in aanmerking — zie emailBuildAndSend() in js/05c-email.js, dat naast de gewone logregel ook
// startISO (het bevestigde tijdstip, als harde UTC-waarde) en tijd (de tekst die de klant al heeft
// gezien, bijv. "10:00–11:00") in D.emailLog opslaat. Zonder eerdere bevestiging weet de server geen
// betrouwbaar tijdstip (dat hangt af van de ritsimulatie, die alleen in de browser draait) en wordt
// er dus ook geen herinnering gestuurd.
//
// Voor het logo in de herinneringsmail: anders dan de gewone bevestigingsmail (die een <img src>
// naar /api/logo gebruikt, want die wordt in de browser opgebouwd, waar het eigen adres wel bekend
// is) zet deze achtergrondtaak de logo-afbeelding zelf — rechtstreeks uit dezelfde Blob Storage
// (branding/logo) — als data-URI in de e-mail. Zo is er geen publiek adres van de app nodig en werkt
// het logo ook als de app achter een wisselend of nog onbekend domein draait.

import { app } from "@azure/functions";
import { readState, updateState } from "./state.mjs";
import { sendMail } from "./email.mjs";
import { getStore } from "../lib/store.mjs";

const ACCENT_BY_PROFIEL = { "schoonmaak-gebouwen": "#0d8a6c", "technische-dienst": "#a15a08" };
const APPNAAM_BY_PROFIEL = { "schoonmaak-gebouwen": "Mijn Schoonmaakroute", "technische-dienst": "Mijn Servicedienst" };
const DEFAULT_ACCENT = "#0a6a88", DEFAULT_APPNAAM = "Mijn Wasroute";

function esc(s) {
  return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
// Een token dat wél in data staat maar (toevallig) leeg is (bijv. {soort} zonder bekend type) wordt
// leeg ingevuld; alleen een token dat helemaal niet bestaat (typefout in het sjabloon) blijft als
// letterlijke {tekst} staan — zelfde gedrag als emailSubst/emailSubstHtml in js/05c-email.js.
function subst(s, data) {
  return String(s || "").replace(/\{(\w+)\}/g, (m, k) => (k in data ? String(data[k] || "") : m));
}
function substHtml(s, data) {
  return String(s || "").replace(/\{(\w+)\}/g, (m, k) => (!(k in data) ? m : k === "logo" || k === "header" ? String(data[k] || "") : esc(String(data[k] || ""))));
}
// {header}: zie emailHeaderHtml() in js/05c-email.js voor de toelichting — zelfde gedrag, hier als
// server-side kopie omdat deze achtergrondtaak geen browsercode kan hergebruiken.
function headerHtml(logo, bedrijf, accent) {
  if (logo) return `<tr><td style="background:#ffffff;border:1px solid #e3e3e3;border-bottom:none;border-radius:8px 8px 0 0;padding:18px 24px;text-align:center">${logo}</td></tr>`;
  return `<tr><td style="background:${esc(accent)};color:#ffffff;padding:18px 24px;border-radius:8px 8px 0 0;font-size:17px;font-weight:bold">${esc(bedrijf)}</td></tr>`;
}
function htmlToText(html) {
  return String(html || "").replace(/<br\s*\/?>/gi, "\n").replace(/<\/p>/gi, "\n\n").replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">").replace(/\n{3,}/g, "\n\n").trim();
}

const REMINDER_DEFAULT_TPL = {
  subject: "Herinnering: uw afspraak op {datum}",
  body: `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;margin:0 auto;font-family:Arial,Helvetica,sans-serif;font-size:14px;color:#1a1a1a">
{header}
<tr><td style="border:1px solid #e3e3e3;border-top:none;border-radius:0 0 8px 8px;padding:24px">
<p style="margin:0 0 16px">Beste {klant},</p>
<p style="margin:0 0 18px">Een korte herinnering aan uw afspraak:</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f5f7f8;border-radius:6px;margin:0 0 20px">
<tr><td style="padding:16px 18px;line-height:1.6">
<b>Soort:</b> {soort}<br>
<b>Datum:</b> {datum}<br>
<b>Tijd:</b> rond {tijd}<br>
<b>Adres:</b> {adres}
</td></tr>
</table>
<p style="margin:0 0 20px">Heeft u vragen of wilt u de afspraak wijzigen? Neem dan gerust contact met ons op.</p>
<p style="margin:0">Met vriendelijke groet,<br>{bedrijf}</p>
</td></tr>
</table>`,
};

// Logo als data-URI (base64, ingebed in de e-mail zelf): geen publiek adres van de app nodig.
// Sommige mailclients (met name Outlook desktop) tonen ingebedde afbeeldingen soms wat minder
// betrouwbaar dan een echte link, maar dat weegt niet op tegen een instelling die moet kloppen voor
// het logo alleen al werkt — en de meeste clients (Gmail, Apple Mail, webmail) tonen een data-URI
// gewoon prima.
async function logoHtml(es) {
  if (!es || !es.hasLogo) return "";
  try {
    const f = await getStore({ name: "wasroute" }).getRaw("branding/logo");
    if (!f || !f.buf) return "";
    const src = `data:${f.type || "image/png"};base64,${Buffer.from(f.buf).toString("base64")}`;
    return `<img src="${esc(src)}" alt="" height="32" style="vertical-align:middle;margin-right:10px;border:0;display:inline-block">`;
  } catch (e) {
    return "";
  }
}
function fmtDatum(iso) {
  try {
    return new Intl.DateTimeFormat("nl-NL", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Amsterdam" }).format(new Date(iso));
  } catch (e) {
    return "";
  }
}

// Vindt de bevestigde, nog-niet-herinnerde afspraken die binnen `hours` uur beginnen (en niet al
// begonnen zijn). Geeft voor elke het complete, op dit moment geldende adres/klant mee (niet de
// momentopname uit de oude bevestiging) plus de context om het sjabloon mee te kunnen vullen.
function vindTeHerinneren(data, hours) {
  const log = Array.isArray(data.emailLog) ? data.emailLog : [];
  const al = new Set(log.filter((x) => x.type === "reminder").map((x) => x.jobKey + "|" + x.startISO));
  const now = Date.now(), venster = hours * 3600000;
  const JOB = {}, LOC = {}, CUS = {}, TYP = {};
  (data.jobs || []).forEach((j) => (JOB[j.id] = j));
  (data.locations || []).forEach((l) => (LOC[l.id] = l));
  (data.customers || []).forEach((c) => (CUS[c.id] = c));
  (data.types || []).forEach((t) => (TYP[t.id] = t));
  return log
    .filter((x) => x.type === "confirmation" && x.status === "sent" && x.startISO && !al.has(x.jobKey + "|" + x.startISO))
    .filter((x) => {
      const t = new Date(x.startISO).getTime();
      return Number.isFinite(t) && t > now && t - now <= venster;
    })
    .map((x) => {
      const j0 = JOB[(x.jobIds || [])[0]];
      const l = j0 && LOC[j0.locationId];
      const cu = l && CUS[l.customerId];
      // Meerdere klussen op één bezoek kunnen van verschillend soort zijn; alle voorkomende soorten
      // (zonder dubbelen) achter elkaar, net als client-side in emailDataFor().
      const soort = [...new Set((x.jobIds || []).map((id) => { const j = JOB[id]; return j && ((TYP[j.type] && TYP[j.type].name) || j.type); }).filter(Boolean))].join(", ");
      return { log: x, klant: (cu && cu.name) || (j0 && j0.plate) || "", adres: l ? [l.address, [l.postcode, l.city].filter(Boolean).join(" ")].filter(Boolean).join(", ") : "", soort };
    });
}

// Opzet: eerst ÉÉN keer lezen en bepalen wat er verstuurd moet worden, dan versturen (elk precies
// één keer, nooit herhaald), en pas daarna de uitkomst wegschrijven via updateState() — dat laatste
// mag gerust een paar keer opnieuw proberen bij een 409 (iemand anders sloeg tegelijk op), want de
// mutator daar doet alleen een idempotente toevoeging (en leest de actuele logregels opnieuw om
// dubbele regels te voorkomen), zonder zelf nog iets te versturen.
async function run(_myTimer, context) {
  const log = (context && context.log) || console.log;
  const { data } = await readState();
  if (!data) return;
  const es = (data.settings && data.settings.email) || {};
  if (!es.reminderEnabled) return;
  const hours = Number(es.reminderHours) > 0 ? Number(es.reminderHours) : 24;
  const due = vindTeHerinneren(data, hours);
  if (!due.length) return;

  const profiel = data.settings && data.settings.profiel;
  const accent = ACCENT_BY_PROFIEL[profiel] || DEFAULT_ACCENT;
  const bedrijf = APPNAAM_BY_PROFIEL[profiel] || DEFAULT_APPNAAM;
  const tpl = (data.emailTemplates && data.emailTemplates.reminder) || REMINDER_DEFAULT_TPL;
  const logo = await logoHtml(es);
  const header = headerHtml(logo, bedrijf, accent);

  const results = [];
  for (const d of due) {
    const tdata = { klant: d.klant, email: d.log.to, adres: d.adres, soort: d.soort, datum: fmtDatum(d.log.startISO), tijd: d.log.tijd || "", bedrijf, accent, logo, header };
    const subject = subst(tpl.subject, tdata), html = substHtml(tpl.body, tdata), text = htmlToText(html);
    let status = "failed", error = "";
    try {
      const r = await sendMail({ to: d.log.to, subject, html, text, from: es.from, fromName: es.fromName, replyTo: es.replyTo });
      status = r.status === "Sent" ? "sent" : "failed";
      error = status === "sent" ? "" : r.error || "Onbekende fout";
    } catch (e) {
      error = String((e && e.message) || e);
    }
    results.push({ id: "rem_" + Math.random().toString(36).slice(2, 10), jobKey: d.log.jobKey, jobIds: d.log.jobIds, startISO: d.log.startISO, to: d.log.to, type: "reminder", subject, sentAt: Date.now(), status, error });
    log(`[reminders] ${d.log.to} (${d.klant || "onbekend"}): ${status}${error ? " - " + error : ""}`);
  }

  await updateState((cur) => {
    const curLog = Array.isArray(cur.emailLog) ? cur.emailLog : [];
    const al = new Set(curLog.filter((x) => x.type === "reminder").map((x) => x.jobKey + "|" + x.startISO));
    const nieuw = results.filter((r) => !al.has(r.jobKey + "|" + r.startISO));
    if (!nieuw.length) return null;
    let emailLog = curLog.concat(nieuw);
    if (emailLog.length > 500) emailLog = emailLog.slice(-500);
    return { ...cur, emailLog };
  });
}

app.timer("email-reminders", { schedule: "0 */15 * * * *", handler: run });
export { run as _run, vindTeHerinneren as _vindTeHerinneren };
