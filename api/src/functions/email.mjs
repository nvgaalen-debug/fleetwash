// Wasroute Planner - e-mail versturen (afspraakbevestigingen), Fase 1 van de e-mailmodule.
// Twee providers, instelbaar per deployment (elke klant van de planner kan zijn eigen keuze maken):
// Microsoft Graph voor een klant die Microsoft 365 gebruikt, of gewone SMTP-gegevens voor elke
// andere mailprovider. Wachtwoorden/sleutels staan uitsluitend als omgevingsvariabele in Azure en
// komen nooit in de browser; de frontend (js/05c-email.js) weet niet welke provider actief is.
//
// Omgevingsvariabelen (Azure Static Web App > Settings > Environment variables):
//   EMAIL_PROVIDER         verplicht: "graph" of "smtp"
//   APP_PASSWORD           optioneel: zelfde wachtwoord als de rest van de app
//
//   Bij EMAIL_PROVIDER=graph (verzenden via een Microsoft 365-postbus, met een app-registratie
//   in Azure AD/Entra met de applicatiemachtiging Mail.Send, admin-consent gegeven):
//     GRAPH_TENANT_ID      de tenant (directory) van de klant
//     GRAPH_CLIENT_ID      application (client) ID van de app-registratie
//     GRAPH_CLIENT_SECRET  client secret van de app-registratie
//     GRAPH_SENDER         postbus waar vandaan verstuurd wordt, bijv. planning@klant.nl
//     (de afzendernaam/-adres uit de instellingen in de app heeft bij Graph geen effect: Graph
//     verstuurt altijd als GRAPH_SENDER zelf, met de weergavenaam van die postbus in Microsoft 365)
//
//   Bij EMAIL_PROVIDER=smtp (verzenden via een gewone SMTP-server):
//     SMTP_HOST, SMTP_USER, SMTP_PASS   verplicht
//     SMTP_PORT                         optioneel, standaard 587
//     SMTP_SECURE                       optioneel: "true" voor impliciete TLS (meestal poort 465)
//
// POST /api/email  { to, subject, text, html?, from?, fromName?, replyTo? }
// -> { status:'Sent'|'Failed', provider, error? }

import { app } from "@azure/functions";
import nodemailer from "nodemailer";

const json = (data, status = 200) => ({
  status,
  headers: { "cache-control": "no-store" },
  jsonBody: data,
});

const TIMEOUT_MS = 8000;

async function sendViaGraph({ to, subject, html, text, replyTo }) {
  const tenant = process.env.GRAPH_TENANT_ID;
  const clientId = process.env.GRAPH_CLIENT_ID;
  const clientSecret = process.env.GRAPH_CLIENT_SECRET;
  const sender = process.env.GRAPH_SENDER;
  if (!tenant || !clientId || !clientSecret || !sender) {
    return { ok: false, error: "Microsoft Graph is niet volledig ingesteld. Zet GRAPH_TENANT_ID, GRAPH_CLIENT_ID, GRAPH_CLIENT_SECRET en GRAPH_SENDER in Azure." };
  }
  let tokenRes, tokenData;
  try {
    tokenRes = await fetch(`https://login.microsoftonline.com/${encodeURIComponent(tenant)}/oauth2/v2.0/token`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, scope: "https://graph.microsoft.com/.default", grant_type: "client_credentials" }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    tokenData = await tokenRes.json().catch(() => ({}));
  } catch (e) {
    return { ok: false, error: "Aanmelden bij Microsoft is niet gelukt (geen verbinding)." };
  }
  if (!tokenRes.ok) return { ok: false, error: tokenData.error_description || "Aanmelden bij Microsoft is mislukt." };

  const message = {
    message: {
      subject,
      body: { contentType: "HTML", content: html || (text || "").replace(/\n/g, "<br>") },
      toRecipients: [{ emailAddress: { address: to } }],
      ...(replyTo ? { replyTo: [{ emailAddress: { address: replyTo } }] } : {}),
    },
    saveToSentItems: true,
  };
  let sendRes;
  try {
    sendRes = await fetch(`https://graph.microsoft.com/v1.0/users/${encodeURIComponent(sender)}/sendMail`, {
      method: "POST",
      headers: { Authorization: `Bearer ${tokenData.access_token}`, "Content-Type": "application/json" },
      body: JSON.stringify(message),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (e) {
    return { ok: false, error: "Microsoft Graph is niet bereikbaar." };
  }
  if (sendRes.status === 202) return { ok: true };
  const errData = await sendRes.json().catch(() => ({}));
  return { ok: false, error: errData?.error?.message || `Microsoft Graph gaf fout ${sendRes.status}` };
}

async function sendViaSmtp({ to, subject, html, text, from, fromName, replyTo }) {
  const host = process.env.SMTP_HOST;
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;
  if (!host || !user || !pass) {
    return { ok: false, error: "SMTP is niet volledig ingesteld. Zet SMTP_HOST, SMTP_USER en SMTP_PASS in Azure (en eventueel SMTP_PORT, SMTP_SECURE)." };
  }
  const port = Number(process.env.SMTP_PORT || 587);
  const secure = process.env.SMTP_SECURE === "true" || port === 465;
  const transporter = nodemailer.createTransport({ host, port, secure, auth: { user, pass } });
  const sender = from || user;
  try {
    await transporter.sendMail({ from: fromName ? `"${fromName}" <${sender}>` : sender, to, subject, text, html, ...(replyTo ? { replyTo } : {}) });
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e?.message || "Versturen via SMTP is mislukt." };
  }
}

async function handler(req) {
  if (req.method !== "POST") return json({ error: "Alleen POST is toegestaan." }, 405);
  const pw = process.env.APP_PASSWORD;
  if (pw && req.headers.get("x-app-password") !== pw) return json({ error: "Wachtwoord vereist." }, 401);

  let b;
  try { b = await req.json(); } catch { return json({ error: "Ongeldig verzoek." }, 400); }
  const to = String(b?.to || "").trim();
  const subject = String(b?.subject || "").trim();
  const text = typeof b?.text === "string" ? b.text : "";
  const html = typeof b?.html === "string" ? b.html : undefined;
  if (!to || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to)) return json({ error: "Ongeldig e-mailadres." }, 400);
  if (!subject) return json({ error: "Onderwerp ontbreekt." }, 400);

  const provider = String(process.env.EMAIL_PROVIDER || "").toLowerCase();
  let result;
  if (provider === "graph") result = await sendViaGraph({ to, subject, html, text, replyTo: b?.replyTo || undefined });
  else if (provider === "smtp") result = await sendViaSmtp({ to, subject, html, text, from: b?.from || undefined, fromName: b?.fromName || undefined, replyTo: b?.replyTo || undefined });
  else return json({ error: "Geen e-mailprovider ingesteld. Zet EMAIL_PROVIDER op 'graph' of 'smtp' in de omgevingsinstellingen van Azure." }, 500);

  if (result.ok) return json({ status: "Sent", provider });
  return json({ status: "Failed", provider, error: result.error }, 502);
}

app.http("email", { methods: ["POST"], authLevel: "anonymous", handler });
