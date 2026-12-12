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
     maakt; een platte-tekstversie wordt automatisch afgeleid door de HTML-tags te strippen;
   - handmatig één bevestiging versturen vanuit de opdrachtdetails (openVisit()), met een voorbeeld
     vooraf en de laatste verzendstatus per bezoek.
   Bulkverzending, automatische herinneringen en wijzigings-/annuleringsberichten zijn latere fasen
   en gebruiken dezelfde serverfunctie en hetzelfde sjabloon-mechanisme. */
const EMAIL_DEFAULT_TPL={subject:'Bevestiging afspraak {datum}',
  body:'<p>Beste {klant},</p><p>Hierbij bevestigen wij uw afspraak op <b>{datum}</b> rond <b>{tijd}</b> op {adres}.</p><p>Met vriendelijke groet,<br>{bedrijf}</p>'};
function emailTpl(){return(D.emailTemplates&&D.emailTemplates.confirmation)||EMAIL_DEFAULT_TPL}
// Voor platte tekst (onderwerp e.d.): token vervangen door de rauwe waarde.
function emailSubst(s,data){return String(s||'').replace(/\{(\w+)\}/g,(m,k)=>data[k]!=null&&data[k]!==''?String(data[k]):m)}
// Voor het HTML-sjabloon: de sjabloontekst zelf blijft intacte HTML, maar elke ingevulde waarde
// wordt ge-escaped, zodat klantgegevens de opmaak niet kunnen breken of ongewenste HTML inbrengen.
function emailSubstHtml(s,data){return String(s||'').replace(/\{(\w+)\}/g,(m,k)=>data[k]!=null&&data[k]!==''?esc(String(data[k])):m)}
// Beste-poging platte-tekstversie van het HTML-sjabloon, als fallback voor mailclients zonder HTML.
function emailHtmlToText(html){return String(html||'').replace(/<br\s*\/?>/gi,'\n').replace(/<\/p>/gi,'\n\n').replace(/<[^>]+>/g,'').replace(/&nbsp;/gi,' ').replace(/&amp;/gi,'&').replace(/&lt;/gi,'<').replace(/&gt;/gi,'>').replace(/\n{3,}/g,'\n\n').trim()}
function emailKey(ids){return ids.slice().sort().join(',')}
function lastEmailLog(ids){return(D.emailLog||[]).filter(x=>x.jobKey===emailKey(ids)).sort((a,b)=>b.sentAt-a.sentAt)[0]}
function emailLogAdd(rec){D.emailLog=(D.emailLog||[]).filter(x=>x.id!==rec.id).concat(rec);if(D.emailLog.length>500)D.emailLog=D.emailLog.slice(-500);save()}
function emailDataFor(ids,date,timeLabel){
  const j0=JOB[ids[0]];if(!j0)return null;const l=LOC[j0.locationId]||{};const cu=CUS[l.customerId]||{};
  return{klant:cu.name||'',email:cu.email||'',adres:[l.address,[l.postcode,l.city].filter(Boolean).join(' ')].filter(Boolean).join(', '),
    datum:fdate(date,{weekday:'long',day:'numeric',month:'long',year:'numeric'}),tijd:timeLabel||'',bedrijf:(typeof T!=='undefined'&&T.appNaam)||''};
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
  <div id="email_info" class="panel sec small" style="margin:0 0 14px;padding:10px 12px" hidden>Verstuurt afspraakbevestigingen via Microsoft Graph (voor een klant met Microsoft 365) of via gewone SMTP-gegevens (voor elke andere mailprovider). Welke van de twee gebruikt wordt, en de bijbehorende wachtwoorden/sleutels, staan als omgevingsvariabele in Azure (<code>EMAIL_PROVIDER=graph</code> of <code>smtp</code>, zie de serverfunctie voor de rest) — niet hier, want die komen nooit in de browser.</div>`;
  const instellingenTab=`${t?`<p class="small" style="margin:0 0 10px">${t.ok?`Testmail verstuurd via ${esc(provLabel||'de ingestelde provider')} ${esc(when(t.at))}`:`<span style="color:var(--bad)">${esc(t.error||'')}</span> <span class="muted">(${esc(when(t.at))})</span>`}</p>`:''}
    <div class="settings">
      <label class="fld"><span>Afzenderadres (alleen bij SMTP)</span><input id="email_from" value="${esc(es.from||'')}" placeholder="bijv. planning@jouwdomein.nl"><small class="muted">Bij Microsoft Graph wordt altijd de postbus uit GRAPH_SENDER gebruikt; dit veld heeft dan geen effect.</small></label>
      <label class="fld"><span>Afzendernaam</span><input id="email_fromName" value="${esc(es.fromName||'')}" placeholder="bijv. ${esc(T.appNaam||'Planning')}"></label>
      <label class="fld"><span>Antwoordadres</span><input id="email_replyTo" type="email" value="${esc(es.replyTo||'')}" placeholder="optioneel"></label>
    </div>
    <div class="row" style="margin-bottom:16px"><button class="btn sm primary" data-act="emailsave">Instellingen opslaan</button></div>
    <h3 style="margin:14px 0 6px;font-size:15px">Testmail</h3>
    <div class="row" style="align-items:center"><input id="email_testto" type="email" class="mini" placeholder="jouw@adres.nl" style="min-width:220px">
      <button class="btn sm" data-act="emailtest"${SERVER?'':' disabled title="Werkt op een gehoste versie van deze app"'}>${I.send} Testmail versturen</button></div>`;
  const sjablonenTab=`<h3 style="margin:0 0 6px;font-size:15px">Afspraakbevestiging</h3>
    <p class="hint" style="margin:0 0 8px">Tokens die worden ingevuld: <code>{klant}</code> <code>{datum}</code> <code>{tijd}</code> <code>{adres}</code> <code>{bedrijf}</code>. Het bericht is HTML — eenvoudige opmaak zoals <code>&lt;b&gt;</code>, <code>&lt;br&gt;</code>, <code>&lt;p&gt;</code> en <code>&lt;a href="..."&gt;</code> werkt.</p>
    <div class="settings">
      <label class="fld wide"><span>Onderwerp</span><input id="email_tpl_subject" value="${esc(tpl.subject)}"></label>
      <label class="fld wide"><span>Bericht (HTML)</span><textarea id="email_tpl_body" rows="8" style="font-family:monospace">${esc(tpl.body)}</textarea></label>
    </div>
    <div class="row" style="margin-bottom:16px"><button class="btn sm primary" data-act="emailtplsave">Sjabloon opslaan</button><button class="btn sm" data-act="emailtplpreview">Voorbeeld</button></div>`;
  return nav+(tab==='sjablonen'?sjablonenTab:instellingenTab);
}
function emailSettingsSave(){
  const v=id=>{const e=$(id);return e?e.value.trim():''};
  D.settings.email={from:v('#email_from'),fromName:v('#email_fromName'),replyTo:v('#email_replyTo')};
  save();render();toast('E-mailinstellingen opgeslagen.');
}
function emailTemplateSave(){
  const subject=($('#email_tpl_subject')||{}).value,body=($('#email_tpl_body')||{}).value;
  D.emailTemplates=D.emailTemplates||{};
  D.emailTemplates.confirmation={subject:(subject||'').trim()||EMAIL_DEFAULT_TPL.subject,body:(body||'').trim()||EMAIL_DEFAULT_TPL.body};
  save();render();toast('Sjabloon opgeslagen.');
}
async function emailSendRaw(to,subject,html,text){
  const es=D.settings.email||{};
  return withPw(()=>api('/api/email',{method:'POST',body:JSON.stringify({to,subject,text,html,from:es.from,fromName:es.fromName,replyTo:es.replyTo})}));
}
async function emailTest(){
  const to=($('#email_testto')||{}).value;
  if(!to||!/.+@.+\..+/.test(to))return toast('Vul een geldig e-mailadres in om de testmail naartoe te sturen.');
  const data={klant:'Test',email:to,adres:'Teststraat 1, 1234 AB Teststad',datum:fdate(todayIso(),{weekday:'long',day:'numeric',month:'long',year:'numeric'}),tijd:'10:00–11:00',bedrijf:T.appNaam||''};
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
function emailTemplatePreview(){
  const subjectRaw=($('#email_tpl_subject')||{}).value||'',bodyRaw=($('#email_tpl_body')||{}).value||'';
  const data={klant:'J. Jansen',email:'test@voorbeeld.nl',adres:'Teststraat 1, 1234 AB Teststad',
    datum:fdate(todayIso(),{weekday:'long',day:'numeric',month:'long',year:'numeric'}),tijd:'10:00–11:00',bedrijf:T.appNaam||''};
  emailShowPreview(emailSubst(subjectRaw,data),emailSubstHtml(bodyRaw,data));
}
function emailPreviewClose(){
  if(EMAIL_PREV_MODAL){$('#modal').innerHTML=EMAIL_PREV_MODAL;$('#modal').hidden=false;EMAIL_PREV_MODAL=null}
  else closeForm();
}
async function emailSend(ids,date,timeLabel,wid,lid){
  const input=$('#comm_to'),to=(input?input.value:'').trim();
  if(!to)return toast('Vul een e-mailadres in.');
  if(!/.+@.+\..+/.test(to))return toast('Dat lijkt geen geldig e-mailadres.');
  const data=emailDataFor(ids,date,timeLabel);if(!data)return;
  const tpl=emailTpl(),subject=emailSubst(tpl.subject,data),html=emailSubstHtml(tpl.body,data),text=emailHtmlToText(html);
  const rec={id:uid('em'),jobKey:emailKey(ids),jobIds:ids,date,to,type:'confirmation',subject,sentAt:Date.now()};
  try{
    const r=await emailSendRaw(to,subject,html,text);
    rec.status=r.status==='Sent'?'sent':'failed';rec.error=r.status==='Sent'?'':(r.error||'Onbekende fout');
  }catch(e){rec.status='failed';rec.error=apiErr(e)}
  emailLogAdd(rec);
  toast(rec.status==='sent'?'Bevestiging verstuurd naar '+to+'.':'Versturen mislukt: '+rec.error);
  if(wid&&lid)openVisit(wid,lid);else render();
}
