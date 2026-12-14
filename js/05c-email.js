/* ---------- e-mail: afspraakbevestigingen (Fase 1 van de e-mailmodule) ----------
   Scope van deze eerste fase, bewust klein gehouden:
   - koppeling met twee providers, instelbaar per deployment via omgevingsvariabelen in Azure
     (serverfunctie api/email.mjs; wachtwoorden/sleutels komen nooit in de browser):
       EMAIL_PROVIDER=graph   voor een klant die Microsoft 365 gebruikt (verzenden via Microsoft
                               Graph, met een app-registratie en een postbus om namens te versturen)
       EMAIL_PROVIDER=smtp    voor een klant met een andere mailprovider (gewone SMTP-gegevens)
     zie api/src/functions/email.mjs voor de precieze omgevingsvariabelen per provider;
   - instellingenscherm (afzendernaam, antwoordadres, en bij SMTP het afzenderadres) bij
     Beheer > API koppelingen > E-mail — welke provider actief is, wordt niet hier maar in Azure
     ingesteld, dus die keuze staat niet in deze (gesynchroniseerde, voor alle planners zichtbare)
     instellingen;
   - één sjabloon ("Afspraakbevestiging"), als HTML met tokens die bij het versturen worden
     ingevuld (eenvoudige opmaak zoals <b>, <br>, <p>, <a href="..."> werkt); de ingevulde
     waarden worden daarbij ge-escaped, zodat een klantnaam met bijv. een "&" de opmaak niet kapot
     maakt; een platte-tekstversie wordt automatisch afgeleid door de HTML-tags te strippen; het
     standaardsjabloon is al opgemaakt in de huisstijl (accentkleur van het actieve profiel) en
     heeft plek voor een optioneel logo (geüpload bij Instellingen, via /api/logo);
   - handmatig één bevestiging versturen vanuit de opdrachtdetails (openVisit()), met een voorbeeld
     vooraf en de laatste verzendstatus per bezoek;
   - of meteen bij het aanmaken van een nieuwe afspraak (editJob()): optioneel e-mailadres
     invullen, dan wordt na het opslaan automatisch een bevestiging gestuurd (emailConfirmNewJob).
   Bulkverzending, automatische herinneringen en wijzigings-/annuleringsberichten zijn latere fasen
   en gebruiken dezelfde serverfunctie en hetzelfde sjabloon-mechanisme. */
// Accentkleur van het actieve profiel (css/app.css, data-profiel/data-theme), zodat de standaard
// e-mail in de huisstijl van déze deployment meekomt zonder dat per profiel iets hardcoded hoeft
// te worden. Val terug op de Wasroute-kleur als er (bijv. in een testomgeving) niets te lezen is.
function emailAccent(){
  try{const v=getComputedStyle(document.documentElement).getPropertyValue('--accent').trim();if(v)return v}catch(e){}
  return'#0a6a88';
}
// Voorbeeldgegevens voor de testmail en de sjabloon-preview (geen echte afspraak nodig).
function emailSampleData(klant,email){
  const bedrijf=T.appNaam||'',accent=emailAccent(),logo=emailLogoHtml();
  const soort=(D.types&&D.types[0]&&D.types[0].name)||'Onderhoud';
  return{klant,email,adres:'Teststraat 1, 1234 AB Teststad',soort,
    datum:fdate(todayIso(),{weekday:'long',day:'numeric',month:'long',year:'numeric'}),tijd:'10:00–11:00',bedrijf,accent,logo,header:emailHeaderHtml(logo,bedrijf,accent)};
}
// Logo (optioneel, geüpload bij Beheer > API koppelingen > E-mail, opgeslagen via /api/logo in
// Blob Storage): de afbeelding zelf staat niet in D (dat zou elke planner-browser log opblazen),
// alleen een vlag + tijdstip zodat de URL met een cache-buster kan worden opgebouwd. {logo} in het
// sjabloon wordt dit kant-en-klare, al-escapete <img>-fragment (of niets als er geen logo is) —
// zie de uitzondering voor 'logo' (en 'header', zie emailHeaderHtml) in emailSubstHtml hieronder.
function emailLogoUrl(){return(typeof location!=='undefined'?location.origin:'')+'/api/logo'+((D.settings.email||{}).logoAt?'?v='+D.settings.email.logoAt:'')}
function emailLogoHtml(){
  if(!(D.settings.email&&D.settings.email.hasLogo))return'';
  return`<img src="${esc(emailLogoUrl())}" alt="" height="32" style="vertical-align:middle;margin-right:10px;border:0;display:inline-block">`;
}
// {header}: het bovenste balkje van het standaardsjabloon, dat vanzelf wisselt met/zonder logo — met
// een eigen logo is de gekleurde balk mét bedrijfsnaam ernaast al snel dubbelop (de merknaam staat
// al in het logo), dus dan toont {header} alleen het logo, zonder kleur en zonder de naam er nog
// eens bij. Zonder logo blijft het de vertrouwde gekleurde balk met bedrijfsnaam.
function emailHeaderHtml(logo,bedrijf,accent){
  // Met logo: een witte, afgeronde kop (dezelfde rand/hoeken als het berichtvak eronder, dat samen
  // één doorlopende kaart vormt) — zodat het ook netjes blijft als het geüploade logo zelf geen
  // transparante achtergrond heeft.
  if(logo)return`<tr><td style="background:#ffffff;border:1px solid #e3e3e3;border-bottom:none;border-radius:8px 8px 0 0;padding:18px 24px;text-align:center">${logo}</td></tr>`;
  return`<tr><td style="background:${esc(accent)};color:#ffffff;padding:18px 24px;border-radius:8px 8px 0 0;font-size:17px;font-weight:bold">${esc(bedrijf)}</td></tr>`;
}
const EMAIL_DEFAULT_TPL={subject:'Bevestiging afspraak {datum}',
  body:`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;margin:0 auto;font-family:Arial,Helvetica,sans-serif;font-size:14px;color:#1a1a1a">
{header}
<tr><td style="border:1px solid #e3e3e3;border-top:none;border-radius:0 0 8px 8px;padding:24px">
<p style="margin:0 0 16px">Beste {klant},</p>
<p style="margin:0 0 18px">Hierbij bevestigen wij uw afspraak:</p>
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
</table>`};
function emailTpl(){return(D.emailTemplates&&D.emailTemplates.confirmation)||EMAIL_DEFAULT_TPL}
// Herinneringsmail (Fase 2): eigen sjabloon, met dezelfde tokens als de bevestiging. Het versturen
// zelf gebeurt niet hier maar server-side (api/src/functions/reminders.mjs, een tijdgestuurde
// functie zonder browser), vandaar dat dat bestand een eigen (identieke) kopie van dit standaard-
// sjabloon en de {token}-vervanging heeft — zie de toelichting bovenaan reminders.mjs.
const EMAIL_REMINDER_DEFAULT_TPL={subject:'Herinnering: uw afspraak op {datum}',
  body:`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;margin:0 auto;font-family:Arial,Helvetica,sans-serif;font-size:14px;color:#1a1a1a">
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
</table>`};
function emailTplReminder(){return(D.emailTemplates&&D.emailTemplates.reminder)||EMAIL_REMINDER_DEFAULT_TPL}
// Voor platte tekst (onderwerp e.d.): token vervangen door de rauwe waarde.
// Een token dat wél in data staat maar (toevallig) leeg is — bijv. {soort} zonder bekend type —
// wordt gewoon leeg ingevuld; alleen een token dat helemaal niet bestaat (typefout in het sjabloon)
// blijft als letterlijke {tekst} staan, zodat zoiets opvalt in plaats van onopgemerkt leeg te blijven.
function emailSubst(s,data){return String(s||'').replace(/\{(\w+)\}/g,(m,k)=>k in data?String(data[k]||''):m)}
// Voor het HTML-sjabloon: de sjabloontekst zelf blijft intacte HTML, maar elke ingevulde waarde
// wordt ge-escaped, zodat klantgegevens de opmaak niet kunnen breken of ongewenste HTML inbrengen.
// Uitzondering: {logo} is al kant-en-klare (en al veilige) HTML die we zelf opbouwden — dat token
// wordt altijd vervangen (ook door niets, als er geen logo is), in plaats van nogmaals te escapen.
function emailSubstHtml(s,data){return String(s||'').replace(/\{(\w+)\}/g,(m,k)=>!(k in data)?m:(k==='logo'||k==='header')?String(data[k]||''):esc(String(data[k]||'')))}
// Beste-poging platte-tekstversie van het HTML-sjabloon, als fallback voor mailclients zonder HTML.
function emailHtmlToText(html){return String(html||'').replace(/<br\s*\/?>/gi,'\n').replace(/<\/p>/gi,'\n\n').replace(/<[^>]+>/g,'').replace(/&nbsp;/gi,' ').replace(/&amp;/gi,'&').replace(/&lt;/gi,'<').replace(/&gt;/gi,'>').replace(/\n{3,}/g,'\n\n').trim()}
// Het exacte, bevestigde beginmoment van een afspraak, als harde (DST-veilige) UTC-waarde — nodig
// omdat de herinneringsmail server-side wordt verstuurd (reminders.mjs), zonder toegang tot de
// ritsimulatie die hier in de browser bepaalt wanneer een klus precies begint. timeLabel is de tekst
// die de klant al te zien kreeg (bijv. "10:00–11:00"); t2m() leest daar het beginuur uit.
function localDateTime(dateStr,minutes){
  const m=/^(\d{4})-(\d{2})-(\d{2})/.exec(dateStr||'');if(!m||minutes==null)return null;
  const mm=Math.round(minutes);
  return new Date(+m[1],+m[2]-1,+m[3],Math.floor(mm/60),((mm%60)+60)%60).toISOString();
}
function emailKey(ids){return ids.slice().sort().join(',')}
function lastEmailLog(ids){return(D.emailLog||[]).filter(x=>x.jobKey===emailKey(ids)).sort((a,b)=>b.sentAt-a.sentAt)[0]}
function emailLogAdd(rec){D.emailLog=(D.emailLog||[]).filter(x=>x.id!==rec.id).concat(rec);if(D.emailLog.length>500)D.emailLog=D.emailLog.slice(-500);save()}
function emailDataFor(ids,date,timeLabel){
  const j0=JOB[ids[0]];if(!j0)return null;const l=LOC[j0.locationId]||{};const cu=CUS[l.customerId]||{};
  const bedrijf=(typeof T!=='undefined'&&T.appNaam)||'',accent=emailAccent(),logo=emailLogoHtml();
  // Meerdere klussen op één bezoek kunnen van verschillend soort zijn (bijv. CV-onderhoud +
  // storing); dan alle voorkomende soorten (zonder dubbelen) achter elkaar.
  const soort=[...new Set(ids.map(id=>{const j=JOB[id];return j&&((TYP[j.type]||{}).name||j.type)}).filter(Boolean))].join(', ');
  return{klant:cu.name||'',email:cu.email||'',adres:[l.address,[l.postcode,l.city].filter(Boolean).join(' ')].filter(Boolean).join(', '),soort,
    datum:fdate(date,{weekday:'long',day:'numeric',month:'long',year:'numeric'}),tijd:timeLabel||'',bedrijf,accent,logo,header:emailHeaderHtml(logo,bedrijf,accent)};
}
/* ---- Beheer > API koppelingen > E-mail: instellingen, sjabloon, testmail ---- */
function emailStatusChip(){
  const t=(D.apiTest||{}).email;if(!SERVER)return'<span class="chip">Alleen op een gehoste versie</span>';
  if(!t)return'<span class="chip">Nog niet getest</span>';
  return t.ok?`<span class="chip ok">${I.check} Werkt</span>`:'<span class="chip bad">Fout</span>';
}
let EMAIL_SUBTAB='instellingen';
function emailBoxHtml(){
  const es=D.settings.email||{},tpl=emailTpl(),t=(D.apiTest||{}).email,prov=(t&&t.provider)||'';
  const when=x=>new Date(x).toLocaleString('nl-NL',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
  const provLabel={graph:'Microsoft Graph (Microsoft 365)',smtp:'SMTP'}[prov]||'';
  const tab=EMAIL_SUBTAB==='sjablonen'?'sjablonen':'instellingen';
  const nav=`<div class="row" style="align-items:center;gap:8px;margin-bottom:14px">
    <div class="seg">
      <button type="button" data-act="emailsubtab" data-v="instellingen" aria-pressed="${tab==='instellingen'}">Instellingen</button>
      <button type="button" data-act="emailsubtab" data-v="sjablonen" aria-pressed="${tab==='sjablonen'}">Sjablonen</button>
    </div>
    <button type="button" class="iconbtn" data-act="emailinfo" title="Uitleg over de twee providers" aria-label="Uitleg over de twee providers">${I.info}</button>
  </div>
  <div id="email_info" class="panel sec small" style="margin:0 0 14px;padding:10px 12px" hidden>
    <p style="margin:0 0 6px">E-mailbevestigingen kunnen op twee manieren verstuurd worden. Welke van de twee gebruikt wordt, kies je zelf — niet hier in de app, maar bij de technische inrichting in Azure:</p>
    <ul style="margin:0 0 8px;padding-left:18px">
      <li><b>Microsoft Graph</b> — als <i>jouw organisatie</i> zelf met Microsoft 365 werkt (Outlook/Exchange Online).</li>
      <li><b>SMTP</b> — voor elke andere situatie, bijvoorbeeld een eigen mailserver of een andere mailprovider.</li>
    </ul>
    <p style="margin:0">Dit wordt ingesteld via de omgevingsvariabele <code>EMAIL_PROVIDER</code> (waarde <code>graph</code> of <code>smtp</code>) op de Azure-functie, samen met de bijbehorende wachtwoorden en sleutels. Dat gebeurt bewust niet hier: die gegevens zijn gevoelig en mogen nooit in de browser terechtkomen. Vraag dit na bij wie de app technisch beheert.</p>
  </div>`;
  const hasLogo=!!es.hasLogo;
  const instellingenTab=`${t?`<p class="small" style="margin:0 0 10px">${t.ok?`Testmail verstuurd via ${esc(provLabel||'de ingestelde provider')} ${esc(when(t.at))}`:`<span style="color:var(--bad)">${esc(t.error||'')}</span> <span class="muted">(${esc(when(t.at))})</span>`}</p>`:''}
    <h3 style="margin:0 0 6px;font-size:15px">Logo (optioneel)</h3>
    <p class="hint" style="margin:0 0 8px">Komt bovenaan de e-mail te staan, naast de bedrijfsnaam. PNG of JPEG, bij voorkeur met een transparante achtergrond.</p>
    <div class="row" style="align-items:center;gap:12px;margin-bottom:16px">
      ${hasLogo?`<img src="${esc(emailLogoUrl())}" alt="" style="height:36px;max-width:160px;object-fit:contain;border:1px solid var(--line);border-radius:6px;background:#fff;padding:4px">`:'<span class="muted small">Geen logo ingesteld</span>'}
      <button type="button" class="btn sm" data-act="emaillogoupload"${SERVER?'':' disabled title="Werkt op een gehoste versie van deze app"'}>${hasLogo?'Ander logo uploaden':'Logo uploaden'}</button>
      ${hasLogo?'<button type="button" class="btn sm ghost" data-act="emaillogoremove">Verwijderen</button>':''}
    </div>
    <div class="settings">
      <label class="fld"><span>Afzenderadres (alleen bij SMTP)</span><input id="email_from" value="${esc(es.from||'')}" placeholder="bijv. planning@jouwdomein.nl"><small class="muted">Bij Microsoft Graph wordt altijd de postbus uit GRAPH_SENDER gebruikt; dit veld heeft dan geen effect.</small></label>
      <label class="fld"><span>Afzendernaam</span><input id="email_fromName" value="${esc(es.fromName||'')}" placeholder="bijv. ${esc(T.appNaam||'Planning')}"></label>
      <label class="fld"><span>Antwoordadres</span><input id="email_replyTo" type="email" value="${esc(es.replyTo||'')}" placeholder="optioneel"></label>
    </div>
    <div class="row" style="margin-bottom:16px"><button class="btn sm primary" data-act="emailsave">Instellingen opslaan</button></div>
    <h3 style="margin:14px 0 6px;font-size:15px">Herinneringsmail</h3>
    <p class="hint" style="margin:0 0 8px">Stuurt automatisch een herinnering vóór een bevestigde afspraak — alleen voor afspraken die al eerder een (gelukte) bevestigingsmail kregen. Sjabloon staat bij het tabblad Sjablonen.</p>
    <label class="row" style="align-items:center;gap:8px;margin-bottom:10px"><input type="checkbox" id="email_reminderOn"${es.reminderEnabled?' checked':''}><span>Herinneringsmail versturen</span></label>
    <div class="settings">
      <label class="fld"><span>Aantal uren van tevoren</span><input id="email_reminderHours" type="number" min="1" max="336" step="1" value="${esc(es.reminderHours||24)}"><small class="muted">Bijv. 24 (een dag) of 48 (twee dagen) van tevoren.</small></label>
    </div>
    <div class="row" style="margin-bottom:16px"><button class="btn sm primary" data-act="emailreminderssave">Herinneringsmail opslaan</button></div>
    <h3 style="margin:14px 0 6px;font-size:15px">Testmail</h3>
    <div class="row" style="align-items:center"><input id="email_testto" type="email" class="mini" placeholder="jouw@adres.nl" style="min-width:220px">
      <button class="btn sm" data-act="emailtest"${SERVER?'':' disabled title="Werkt op een gehoste versie van deze app"'}>${I.send} Testmail versturen</button></div>`;
  const remTpl=emailTplReminder();
  const sjablonenTab=`<h3 style="margin:0 0 6px;font-size:15px">Afspraakbevestiging</h3>
    <p class="hint" style="margin:0 0 8px">Tokens die worden ingevuld: <code>{klant}</code> <code>{soort}</code> <code>{datum}</code> <code>{tijd}</code> <code>{adres}</code> <code>{bedrijf}</code> <code>{logo}</code> <code>{header}</code>. Het bericht is HTML — eenvoudige opmaak zoals <code>&lt;b&gt;</code>, <code>&lt;br&gt;</code>, <code>&lt;p&gt;</code> en <code>&lt;a href="..."&gt;</code> werkt. <code>{soort}</code> is het soort afspraak (bijv. "CV-onderhoud", "Storing verhelpen" — bij meerdere klussen op één bezoek alle voorkomende soorten achter elkaar); <code>{logo}</code> wordt het logo-plaatje (of niets zonder logo); <code>{header}</code> is de bovenste balk van het standaardsjabloon en wisselt vanzelf: de gekleurde balk met bedrijfsnaam zonder logo, of juist alleen het logo (zonder kleur/naam erbij) als er een logo is ingesteld bij Instellingen. Zelf geen tags omheen zetten.</p>
    <div class="settings">
      <label class="fld wide"><span>Onderwerp</span><input id="email_tpl_subject" value="${esc(tpl.subject)}"></label>
      <label class="fld wide"><span>Bericht (HTML)</span><textarea id="email_tpl_body" rows="8" style="font-family:monospace">${esc(tpl.body)}</textarea></label>
    </div>
    <div class="row" style="margin-bottom:16px"><button class="btn sm primary" data-act="emailtplsave">Sjabloon opslaan</button><button class="btn sm" data-act="emailtplpreview">Voorbeeld</button><button class="btn sm ghost" data-act="emailtplreset">Standaard herstellen</button></div>
    <h3 style="margin:18px 0 6px;font-size:15px">Herinnering</h3>
    <p class="hint" style="margin:0 0 8px">Zelfde tokens als hierboven. Aan/uit en het aantal uren van tevoren staan bij het tabblad Instellingen.</p>
    <div class="settings">
      <label class="fld wide"><span>Onderwerp</span><input id="email_rem_subject" value="${esc(remTpl.subject)}"></label>
      <label class="fld wide"><span>Bericht (HTML)</span><textarea id="email_rem_body" rows="8" style="font-family:monospace">${esc(remTpl.body)}</textarea></label>
    </div>
    <div class="row" style="margin-bottom:16px"><button class="btn sm primary" data-act="emailremtplsave">Sjabloon opslaan</button><button class="btn sm" data-act="emailremtplpreview">Voorbeeld</button><button class="btn sm ghost" data-act="emailremtplreset">Standaard herstellen</button></div>`;
  return nav+(tab==='sjablonen'?sjablonenTab:instellingenTab);
}
function emailSettingsSave(){
  const v=id=>{const e=$(id);return e?e.value.trim():''};
  // hasLogo/logoAt horen hier ook bij, maar staan niet in dit formulier (zie emailLogoUpload/
  // emailLogoRemove) — met Object.assign blijven ze overeind bij het opslaan van de overige velden.
  D.settings.email=Object.assign({},D.settings.email,{from:v('#email_from'),fromName:v('#email_fromName'),replyTo:v('#email_replyTo')});
  save();render();toast('E-mailinstellingen opgeslagen.');
}
function emailRemindersSave(){
  const on=!!($('#email_reminderOn')||{}).checked;
  let uren=parseInt(($('#email_reminderHours')||{}).value,10);
  if(!Number.isFinite(uren)||uren<1)uren=24;
  D.settings.email=Object.assign({},D.settings.email,{reminderEnabled:on,reminderHours:uren});
  save();render();toast('Herinneringsmail-instellingen opgeslagen.');
}
// Een logo wordt verkleind naar hoogte maxH en als PNG (dus met transparantie) geüpload naar
// /api/logo (Blob Storage) — zie api/src/functions/planning.mjs. Dezelfde canvas-aanpak als
// fotoVerkleind() in medewerker.html, maar als PNG in plaats van JPEG.
function emailLogoResize(file,maxH){
  return new Promise((ok,nee)=>{
    const url=URL.createObjectURL(file),img=new Image();
    img.onload=()=>{try{const s=Math.min(1,maxH/img.height);const c=document.createElement('canvas');c.width=Math.max(1,Math.round(img.width*s));c.height=Math.max(1,Math.round(img.height*s));c.getContext('2d').drawImage(img,0,0,c.width,c.height);ok(c.toDataURL('image/png'))}catch(e){nee(e)}finally{URL.revokeObjectURL(url)}};
    img.onerror=()=>{URL.revokeObjectURL(url);nee(new Error('Dit lijkt geen afbeelding te zijn.'))};
    img.src=url;
  });
}
function emailLogoUpload(){
  const inp=document.createElement('input');inp.type='file';inp.accept='image/png,image/jpeg';
  inp.onchange=async()=>{
    const f=inp.files&&inp.files[0];if(!f)return;
    try{
      toast('Logo wordt verwerkt…');
      const data=await emailLogoResize(f,160);
      await withPw(()=>api('/api/logo',{method:'POST',body:JSON.stringify({image:data})}));
      D.settings.email=Object.assign({},D.settings.email,{hasLogo:true,logoAt:Date.now()});
      save();render();toast('Logo opgeslagen.');
    }catch(e){toast('Logo opslaan mislukt: '+apiErr(e))}
  };
  inp.click();
}
async function emailLogoRemove(){
  try{
    await withPw(()=>api('/api/logo',{method:'POST',body:JSON.stringify({action:'wis'})}));
    D.settings.email=Object.assign({},D.settings.email,{hasLogo:false});delete D.settings.email.logoAt;
    save();render();toast('Logo verwijderd.');
  }catch(e){toast('Verwijderen mislukt: '+apiErr(e))}
}
function emailTemplateSave(which){
  const isRem=which==='reminder';
  const subject=($(isRem?'#email_rem_subject':'#email_tpl_subject')||{}).value,body=($(isRem?'#email_rem_body':'#email_tpl_body')||{}).value;
  const dflt=isRem?EMAIL_REMINDER_DEFAULT_TPL:EMAIL_DEFAULT_TPL;
  D.emailTemplates=D.emailTemplates||{};
  D.emailTemplates[isRem?'reminder':'confirmation']={subject:(subject||'').trim()||dflt.subject,body:(body||'').trim()||dflt.body};
  save();render();toast('Sjabloon opgeslagen.');
}
// Een eerder opgeslagen sjabloon staat vast met de HTML van toen — een latere verbetering aan de
// standaardtekst (zoals {header}) bereikt dat niet vanzelf. Deze knop zet het sjabloon weer terug
// naar de huidige standaard, zodat zo'n verbetering alsnog gebruikt wordt.
function emailTemplateReset(which){
  const isRem=which==='reminder';
  if(!confirm('Eigen aanpassingen aan dit sjabloon gaan verloren. Doorgaan?'))return;
  if(D.emailTemplates)delete D.emailTemplates[isRem?'reminder':'confirmation'];
  save();render();toast('Sjabloon teruggezet naar standaard.');
}
async function emailSendRaw(to,subject,html,text){
  const es=D.settings.email||{};
  return withPw(()=>api('/api/email',{method:'POST',body:JSON.stringify({to,subject,text,html,from:es.from,fromName:es.fromName,replyTo:es.replyTo})}));
}
async function emailTest(){
  const to=($('#email_testto')||{}).value;
  if(!to||!/.+@.+\..+/.test(to))return toast('Vul een geldig e-mailadres in om de testmail naartoe te sturen.');
  const data=emailSampleData('Test',to);
  const tpl=emailTpl(),subject='[Test] '+emailSubst(tpl.subject,data),html=emailSubstHtml(tpl.body,data),text=emailHtmlToText(html);
  try{
    const r=await emailSendRaw(to,subject,html,text);
    D.apiTest={...(D.apiTest||{}),email:{ok:r.status==='Sent',at:Date.now(),provider:r.provider||'',error:r.status==='Sent'?'':(r.error||'Onbekende fout')}};
    save();render();toast(r.status==='Sent'?'Testmail verstuurd naar '+to+'.':'Versturen mislukt: '+(r.error||'onbekende fout'));
  }catch(e){
    D.apiTest={...(D.apiTest||{}),email:{ok:false,at:Date.now(),error:apiErr(e)}};
    save();render();toast('Versturen mislukt: '+apiErr(e));
  }
}
/* ---- Opdrachtdetails (openVisit()): klantcommunicatie per bezoek ---- */
function emailCommHtml(ids,date,timeLabel,wid,lid){
  const data=emailDataFor(ids,date,timeLabel);if(!data)return'';
  const last=lastEmailLog(ids);
  const when=x=>new Date(x).toLocaleString('nl-NL',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
  const status=!last?'<span class="muted small">Nog niet verstuurd</span>'
    :last.status==='sent'?`<span class="chip ok">${I.check} Verstuurd ${esc(when(last.sentAt))}</span>`
    :`<span class="chip bad" title="${esc(last.error||'')}">Mislukt ${esc(when(last.sentAt))}</span>`;
  return`<div class="panel sec" style="margin:10px 0;padding:10px 12px"><div class="row" style="align-items:center;margin-bottom:8px"><b style="font-size:13px">Klantcommunicatie</b><span class="sp"></span>${status}</div>
    <div class="row" style="gap:8px;flex-wrap:wrap;align-items:center">
      <input type="email" id="comm_to" class="mini" style="min-width:220px;flex:1" value="${esc(last?last.to:data.email)}" placeholder="e-mailadres klant">
      <button class="btn sm" data-act="emailpreview" data-ids="${ids.join(',')}" data-date="${date}" data-time="${esc(timeLabel||'')}">Voorbeeld</button>
      <button class="btn sm primary" data-act="emailsend" data-ids="${ids.join(',')}" data-date="${date}" data-time="${esc(timeLabel||'')}" data-wid="${wid}" data-loc="${lid}"${SERVER?'':' disabled title="Werkt op een gehoste versie van deze app"'}>${I.send} Bevestiging versturen</button>
    </div></div>`;
}
let EMAIL_PREV_MODAL=null;
// Gedeeld door de per-bezoek-preview (emailPreview) en de sjabloon-preview in de instellingen
// (emailTemplatePreview): toont de echte opmaak (vet, links, witregels), niet de kale HTML-tags.
function emailShowPreview(subject,html){
  // "Voorbeeld" wordt soms geopend vanuit een al openstaand scherm (Opdrachtdetails); er is maar
  // één #modal-element in de app, dus de inhoud ervan bewaren en bij sluiten terugzetten, in
  // plaats van het onderliggende scherm te overschrijven en zo per ongeluk te sluiten.
  EMAIL_PREV_MODAL=$('#modal').hidden?null:$('#modal').innerHTML;
  FORM=null;$('#modal').innerHTML=`<div class="dlg" role="dialog" aria-modal="true" aria-labelledby="epT" style="width:min(560px,100%)">
    <h3 id="epT">Voorbeeld e-mail</h3>
    <p class="small muted" style="margin:0 0 4px">Onderwerp</p><p style="margin:0 0 10px"><b>${esc(subject)}</b></p>
    <p class="small muted" style="margin:0 0 4px">Bericht</p><div class="small" style="background:#fff;color:#1a1a1a;border:1px solid var(--line);padding:14px;border-radius:6px">${html}</div>
    <div class="dlg-foot"><span class="sp"></span><button type="button" class="btn primary" data-act="emailpreviewx">Sluiten</button></div></div>`;
  $('#modal').hidden=false;
}
function emailPreview(ids,date,timeLabel){
  const data=emailDataFor(ids,date,timeLabel);if(!data)return;
  const tpl=emailTpl();
  emailShowPreview(emailSubst(tpl.subject,data),emailSubstHtml(tpl.body,data));
}
function emailTemplatePreview(which){
  const isRem=which==='reminder';
  const subjectRaw=($(isRem?'#email_rem_subject':'#email_tpl_subject')||{}).value||'',bodyRaw=($(isRem?'#email_rem_body':'#email_tpl_body')||{}).value||'';
  const data=emailSampleData('J. Jansen','test@voorbeeld.nl');
  emailShowPreview(emailSubst(subjectRaw,data),emailSubstHtml(bodyRaw,data));
}
function emailPreviewClose(){
  if(EMAIL_PREV_MODAL){$('#modal').innerHTML=EMAIL_PREV_MODAL;$('#modal').hidden=false;EMAIL_PREV_MODAL=null}
  else closeForm();
}
// Gedeeld door emailSend (per bestaande afspraak, vanuit Opdrachtdetails) en emailConfirmNewJob
// (meteen bij het aanmaken van een nieuwe afspraak): sjabloon invullen, versturen en loggen.
async function emailBuildAndSend(ids,date,timeLabel,to){
  const data=emailDataFor(ids,date,timeLabel);if(!data)return null;
  const tpl=emailTpl(),subject=emailSubst(tpl.subject,data),html=emailSubstHtml(tpl.body,data),text=emailHtmlToText(html);
  // startISO/tijd: alleen gebruikt door de herinneringsmail (zie hierboven bij localDateTime) —
  // vastgelegd op het moment van bevestigen, dus bij het bevestigde tijdstip, niet bij een latere
  // (eventueel andere) planning.
  const rec={id:uid('em'),jobKey:emailKey(ids),jobIds:ids,date,to,type:'confirmation',subject,sentAt:Date.now(),tijd:timeLabel||'',startISO:localDateTime(date,t2m(timeLabel))};
  try{
    const r=await emailSendRaw(to,subject,html,text);
    rec.status=r.status==='Sent'?'sent':'failed';rec.error=r.status==='Sent'?'':(r.error||'Onbekende fout');
  }catch(e){rec.status='failed';rec.error=apiErr(e)}
  emailLogAdd(rec);
  return rec;
}
async function emailSend(ids,date,timeLabel,wid,lid){
  const input=$('#comm_to'),to=(input?input.value:'').trim();
  if(!to)return toast('Vul een e-mailadres in.');
  if(!/.+@.+\..+/.test(to))return toast('Dat lijkt geen geldig e-mailadres.');
  const rec=await emailBuildAndSend(ids,date,timeLabel,to);if(!rec)return;
  toast(rec.status==='sent'?'Bevestiging verstuurd naar '+to+'.':'Versturen mislukt: '+rec.error);
  if(wid&&lid)openVisit(wid,lid);else render();
}
/* ---- Meteen bij het aanmaken van een nieuwe afspraak (editJob() in 04-weergave-beheer.js) ---- */
async function emailConfirmNewJob(jobId,date,to){
  const nj=JOB[jobId];if(!nj)return;
  const info=jobPlanInfo(nj);
  const timeLabel=info.start!=null?m2t(info.start)+'–'+m2t(info.start+jobDur(nj)):'';
  const rec=await emailBuildAndSend([jobId],date,timeLabel,to);if(!rec)return;
  toast(rec.status==='sent'?'Bevestiging verstuurd naar '+to+'.':'Afspraak opgeslagen, maar bevestiging versturen is mislukt: '+rec.error);
}
