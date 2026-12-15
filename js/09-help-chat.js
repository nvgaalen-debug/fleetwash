// Wasroute Planner / i-Service - hulp-chat (zie hcEnsureUI() hieronder voor de volledige werking).
const HC_HANDLEIDING = "# Wasroute Planner: gebruikershandleiding\n\nDeze handleiding beschrijft hoe je de planner dagelijks gebruikt. Voor installatie, Netlify en koppelingen (OpenRouteService, PDOK, Business Central, medewerker-app) zie `LEESMIJ.md`.\n\n## 1. Opslag\n- Alle gegevens staan op de server. Er wordt niets meer lokaal opgeslagen, dus je ziet op elk apparaat dezelfde planning.\n- Elke wijziging (handmatig, import of AI) gaat direct naar de server.\n- Werkt iemand anders tegelijk aan dezelfde planning en is die eerder opgeslagen, dan laadt de app de serverversie opnieuw in en verschijnt de melding \"Iemand anders heeft de planning net opgeslagen\". Controleer daarna je wijziging en voer hem opnieuw in als dat nodig is.\n- Verschijnt \"Opslaan op de server mislukt\", dan is de wijziging niet bewaard. Probeer het opnieuw.\n\n## 2. De dagplanning\nOp de pagina **Planning** zie je per dag:\n- Een rij per medewerker, met de bezetting, reistijd en het aantal bezoeken.\n- Blokken: **reinigen** (donker), **rijden** (gestreept), **wachten op tijdvenster**, **pauze** (P) en het **terugrijden** aan het einde.\n- Een te laat bezoek of een overschreden werktijd krijgt een rode markering.\n- Klik op de naam van een medewerker om het **ritpaneel** te openen. Daar zie je de volgorde van de bezoeken, de tijden en de knoppen voor die medewerker.\n\nEen bezoek verplaatsen kan door het blok naar een andere medewerker te slepen. Daarna wordt de planning van die medewerker opnieuw berekend.\n\n## 3. Automatisch plannen\n- Klik op **Automatisch plannen** om de dag opnieuw te verdelen. Daarbij blijven vastgezette afspraken staan.\n- Medewerkers met een handmatige wijziging (zie hieronder) houden hun route. De andere medewerkers worden opnieuw ingepland, en niet-ingeplande afspraken komen bij hen terecht.\n- Lukt een afspraak niet, dan staat er in de opdrachtenlijst de reden. Die melding kan ook betekenen dat de medewerker die dag niet genoeg tijd heeft.\n\n## 4. Vastzetten en handmatige wijzigingen\n- Een afspraak die je op een **gekozen tijd** of in een **gekozen rit** zet, wordt vastgezet. Bij automatisch plannen blijft die afspraak dan op die plek en tijd.\n- Een afspraak die je op de **beste plek** in de rit zet, wordt niet vastgezet. Die kan de planner later nog verplaatsen.\n- Een medewerker waarbij je zelf iets hebt aangepast (slepen, de volgorde optimaliseren, een afspraak vastzetten), krijgt een handmatige markering. Bij herplannen blijft die medewerker dan staan.\n- **Vastzetting opheffen** in een afspraak (dialoog van de opdracht) heft alleen de vastzetting van die afspraak op. De planning wordt daarna opnieuw berekend.\n- **Vastzetten opheffen** in de balk boven de dagplanning heft alle vastzettingen en handmatige markeringen van die dag op. De planning verandert pas als je daarna op **Automatisch plannen** klikt.\n- De dag heeft de markering **Handmatig aangepast** zolang er vastzettingen of handmatige wijzigingen op die dag staan.\n\n## 5. Een nieuwe afspraak toevoegen\nEr zijn twee ingangen, en ze bepalen samen hoe de afspraak geplaatst wordt:\n\n**De knop \"Nieuwe opdracht\"** (boven de pagina Opdrachten, of in een lege dagplanning) opent meteen een leeg formulier. De app bepaalt zelf bij wie en waar de afspraak het beste past (zoals **Automatisch plannen**, zie punt 3) — er wordt niets vastgezet.\n\n**Rechtsklikken in de dagplanning** geeft fijnere keuzes bij één specifieke medewerker:\n- **Nieuwe afspraak op deze locatie** (rechtsklik op een bestaand bezoek): een extra klus aansluitend aan een bezoek dat er al staat, bij dezelfde medewerker.\n- **Nieuwe afspraak om \\<tijd>** (rechtsklik op een leeg deel van de rij): wordt vastgezet op dat exacte tijdstip.\n- **Nieuwe afspraak op een ander tijdstip**: bij dezelfde medewerker, maar jij typt zelf de tijd in.\n- **Nieuwe afspraak voor \\<naam>**: op de beste plek in de rit van die medewerker. Wordt niet vastgezet.\n- **Nieuwe afspraak, automatisch plannen**: hetzelfde als de knop \"Nieuwe opdracht\".\n\nZoek je een klant of locatie die nog niet bestaat, gebruik dan **+ Nieuwe klant of locatie** in het zoekveld. Na opslaan keert de app terug naar je opdracht, met de ingevulde gegevens.\n\n## 6. Pauzes\nEr zijn twee manieren om pauzes te regelen.\n\n**Algemene pauzeregel** (Beheer > Planning en reistijd). Die geldt voor alle medewerkers:\n- **Pauze (min)**: de duur. 0 betekent geen pauze.\n- **Pauze vanaf**: de pauze begint niet eerder dan dit tijdstip.\n- **Pauze uiterlijk**: de pauze begint uiterlijk op dit tijdstip, ook als een vaste afspraak daardoor later wordt. Bij 13:30 en 30 minuten loopt de pauze dus tot 14:00. Leeg betekent geen grens.\n- Een pauze wordt bij voorkeur in een wachttijd of tussen twee bezoeken gezet. Er wordt niet in een rit gepauzeerd.\n\n**Pauze per medewerker en per dag** (in het ritpaneel, knop **Pauze deze dag**):\n- Je stelt de duur, het venster (vanaf en uiterlijk) en eventueel een **vast startmoment** in. Die instellingen gelden alleen voor die medewerker op die dag.\n- Een vast startmoment blijft staan bij automatisch plannen. Bezoeken, reistijd en wachttijd worden eromheen gepland.\n- Met de knop **Pauze deze dag** kun je een pauze ook verwijderen. Daarna geldt weer de algemene regel.\n\nJe hoeft dit per dag niet in te stellen. De algemene regel geldt zolang je niets per medewerker opgeeft.\n\n## 7. Werktijd en volgorde op één dag\n- **Werktijd deze dag** (ritpaneel): wijkt de werktijd van een medewerker op die dag af, dan stel je dat hier in. De afwijking wordt gemarkeerd.\n- **Volgorde optimaliseren** (ritpaneel): zet de bezoeken van die medewerker in de kortste volgorde. De vastgezette afspraken blijven op hun plek.\n\n## 8. Feestdagen\nOnder Beheer > Planning en reistijd vink je de feestdagen aan waarop niemand werkt. Op die dagen wordt niets ingepland.\n\n## 9. Importeren uit Excel\n- Importeer een bestand en de app plant de nieuwe afspraken in. Daarna volgt de automatische planning (zie punt 3).\n- Heb je een tijd ingevuld in de Excel, dan wordt die tijd als vaste tijd gezien.\n- Na een import loopt de app automatisch door: exacte posities via PDOK, dan echte rijtijden (als OpenRouteService aanstaat), en dan de planning.\n\n## 10. Berichten\n- Stuur een bericht via **Planning > Berichten**, of in een bezoek via **Bericht aan …**. Je kiest één medewerker of meerdere, en kunt een urgent bericht markeren.\n- Je ziet per bericht wanneer het is gelezen. Antwoorden van medewerkers verschijnen met een rode teller bij Planning en Berichten.\n\n## 11. Archief\nDagen die je niet meer nodig hebt, zet je in het **archief**. Gearchiveerde dagen tellen niet meer mee in de planning.\n\n## 12. Gereed melden, handtekening en werkbon\nDe monteur rondt een klus af in de medewerker-app, op zijn eigen telefoon.\n\n**Gereed melden**\n- Bij elke klus staan drie knoppen: **Gereed**, **Opmerking** en **Probleem**.\n- Bij **Gereed** volgt een ondertekenscherm: de vaste akkoordtekst, een naam (vooraf ingevuld met de contactpersoon van de klant) en een tekenveld. Na **Bevestigen en gereed melden** staat de klus op \"Gereed\" met een handtekening.\n- Is er niemand om te laten tekenen? Dan kiest de monteur onderaan **Niet mogelijk om te laten ondertekenen** en een reden (Klant niet aanwezig / Klant weigert te tekenen / Geen bevoegde contactpersoon aanwezig / Anders, met verplichte toelichting). De klus komt dan op \"Gereed, niet ondertekend\" met die reden; dit blokkeert het gereed melden dus niet.\n- Een opmerking achteraf toevoegen of wijzigen op een al gereed gemelde klus vraagt niet opnieuw om een handtekening — de bestaande handtekening (of reden) blijft ongemoeid staan.\n\n**Meerdere werkzaamheden op één adres: alles in één keer gereed melden**\n- Staan er bij één bezoek meerdere werkzaamheden (bijvoorbeeld onderhoud én een reparatie), dan verschijnt bovenaan het bezoek ook de knop **Alles gereed melden (N)**. De losse knoppen **Gereed** / **Opmerking** / **Probleem** per werkzaamheid blijven daarnaast gewoon bestaan.\n- **Alles gereed melden** doorloopt dezelfde ondertekenstap (of **Niet mogelijk om te laten ondertekenen**) als bij een losse klus, maar dan één keer voor het hele bezoek: na bevestigen staan alle werkzaamheden op \"Gereed\" met diezelfde handtekening.\n- Kan niet alles tegelijk klaar? Dan gebruikt de monteur voor het ene de losse knop **Gereed** (met eigen handtekening) en voor het andere **Probleem** (met reden) — de knop **Alles gereed melden** verdwijnt vanzelf zodra er nog maar één werkzaamheid open staat.\n\n**Wat de planner ziet**\n- Bij een gereed gemelde klus staat een ✍️-icoon (ondertekend) of een 📝-icoon (niet ondertekend, met reden) — zowel in de dagplanning als in het bezoek-overzicht. Klik erop voor de details: de handtekening, de naam en het moment van ondertekenen, en de klant-/opdrachtgegevens zoals die er op dat moment uitzagen. Een latere wijziging van de opdracht past dat niet met terugwerkende kracht aan.\n- Is een klus meerdere keren ondertekend (bijvoorbeeld na **Ongedaan maken** en opnieuw gereed melden), dan staat in hetzelfde scherm ook **Eerdere ondertekeningen**, elk met zijn eigen tijdstip en bevroren gegevens.\n- Vanuit dat scherm, of met hetzelfde icoon in de dagplanning of het bezoek-overzicht, download je de werkbon als PDF (**Download werkbon (PDF)**): klant- en opdrachtgegevens, de uitgevoerde werkzaamheden, de opmerking en de handtekening (of de reden waarom niet getekend is) met naam en datum/tijd.\n- Staan er bij één bezoek meerdere werkzaamheden, dan is er in plaats van een los werkbon-knopje per werkzaamheid één gecombineerde knop **Werkbon (PDF)** voor het hele bezoek (in het bezoek-scherm en in de dagplanning), zodra minstens één ervan gereed gemeld is. Die ene werkbon toont dan alle werkzaamheden samen: de afgeronde met hun (gedeelde) handtekening, en wat nog niet uitgevoerd is onder **Nog niet uitgevoerd** met de reden — zo geeft de werkbon ook bij een deels afgerond bezoek een eerlijk beeld.\n- Heeft de monteur een foto bij oplevering toegevoegd, dan staat er ook een 📷-icoon; klik erop om de foto's te bekijken.\n\n## 13. Veelgestelde vragen\n\n**Een afspraak wordt niet ingepland, terwijl medewerkers een lege agenda hebben.**\nControleer of de dag de markering \"Handmatig aangepast\" heeft. Klik op **Automatisch plannen**. Blijft de afspraak onbemand, dan is er mogelijk geen medewerker die hem binnen de werktijd kan doen. Lees de reden in de opdrachtenlijst.\n\n**De pauze komt niet in het venster.**\nEr is in dat venster geen wachttijd of pauzemoment tussen twee bezoeken. Een pauze midden in een rit wordt niet gepland. Verschuif een bezoek of zet een vast startmoment bij die medewerker.\n\n**Mijn wijziging is verdwenen.**\nWaarschijnlijk heeft iemand anders tegelijk opgeslagen. Controleer de planning en voer je wijziging opnieuw in.\n";

/* Hulp-chat: vlottende knop rechtsonder op de planner-pagina. Beantwoordt vragen over het gebruik
   van de app, op basis van de gebruikershandleiding (zie HC_HANDLEIDING hieronder - een kopie van
   GEBRUIKERSHANDLEIDING.md; werk die mee bij als de handleiding inhoudelijk wijzigt).
   Gebruikt dezelfde AI-route als het AI-advies bij Slim voorstel: binnen Claude via de
   sample-capability (SAMPLE.json), op een gehoste versie via de bestaande serverfunctie
   /api/ai-advies (serverAI(), aiMode(), getPw(), pwStore() - zie js/03-medewerker-en-voorstellen.js).
   Alleen hier geladen (index.html), niet in de medewerker-app (medewerker.html). */

let HC_MSGS = [], HC_BUSY = false, HC_CTL = null;

function hcSystemPrompt() {
  const appNaam = (PRF && PRF.naam) || 'deze planner';
  const bedrijf = T.bedrijf ? ` bij ${T.bedrijf}` : '';
  return `Je bent de ingebouwde hulp-assistent van ${appNaam}${bedrijf}, een planning- en routeapp voor een servicedienst. Je helpt de gebruiker met vragen over het GEBRUIK van deze app.

Regels:
- Antwoord altijd in het Nederlands, kort en praktisch (meestal 1-5 zinnen, eventueel met een paar bullets).
- Baseer je antwoord uitsluitend op de gebruikershandleiding hieronder. Verzin geen knoppen, menu's of functies die daar niet in staan.
- Noem knopnamen en menu-items exact zoals ze in de handleiding staan (bijvoorbeeld "Automatisch plannen", "Vastzetten opheffen").
- Staat het antwoord niet in de handleiding, zeg dat dan eerlijk ("Dat staat niet in de handleiding...") in plaats van te gokken.
- Dit is geen chatbot voor andere onderwerpen: bij vragen die niets met het gebruik van deze planner te maken hebben, wijs je er vriendelijk op dat je alleen voor deze app bedoeld bent.
- Antwoord met alleen een JSON-object, zonder andere tekst: {"reply":"<je antwoord>"}

Gebruikershandleiding:
"""
${HC_HANDLEIDING}
"""`;
}

function hcEnsureUI() {
  if ($('#helpFab')) return;
  const fab = document.createElement('button');
  fab.id = 'helpFab'; fab.type = 'button'; fab.title = 'Hulp bij deze app'; fab.setAttribute('aria-label', 'Hulp bij deze app');
  fab.innerHTML = I.chat;
  fab.onclick = hcToggle;
  document.body.appendChild(fab);

  const panel = document.createElement('div');
  panel.id = 'helpPanel'; panel.hidden = true; panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-label', 'Hulp bij deze app');
  panel.innerHTML = `
    <div class="hc-head"><b>Hulp bij deze app</b><button type="button" class="iconbtn" id="hcClose" aria-label="Sluiten" style="font-size:16px">✕</button></div>
    <div class="hc-msgs" id="hcMsgs"></div>
    <div class="hc-pw" id="hcPwRow" hidden><input type="password" id="hcPw" class="mini" placeholder="App-wachtwoord" aria-label="App-wachtwoord" autocomplete="current-password"><button type="button" class="btn sm" id="hcPwOk">OK</button></div>
    <div class="hc-foot" id="hcForm"><textarea id="hcInput" rows="1" placeholder="Stel een vraag over het gebruik van de app..." aria-label="Je vraag"></textarea><button type="button" class="iconbtn" aria-label="Verstuur">${I.send}</button></div>`;
  document.body.appendChild(panel);

  $('#hcForm button').onclick = () => hcSend();
  $('#hcInput').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); hcSend(); } });
  $('#hcClose').onclick = () => { panel.hidden = true; };
  $('#hcPwOk').onclick = () => { const v = $('#hcPw').value; if (!v) return; pwStore(v); $('#hcPwRow').hidden = true; hcRetryLast(); };
  $('#hcPw').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); $('#hcPwOk').click(); } });
}

function hcToggle() {
  hcEnsureUI();
  const panel = $('#helpPanel');
  panel.hidden = !panel.hidden;
  if (!panel.hidden) {
    if (!HC_MSGS.length) HC_MSGS.push({ role: 'bot', text: 'Hoi! Stel gerust een vraag over het gebruik van de planner, bijvoorbeeld "hoe zet ik een afspraak vast?" of "waar zie ik de handtekening van een klus?".' });
    hcRender();
    setTimeout(() => { const i = $('#hcInput'); if (i) i.focus(); }, 20);
  }
}

function hcRender() {
  const box = $('#hcMsgs'); if (!box) return;
  box.innerHTML = HC_MSGS.map(m => `<div class="hc-msg ${m.role === 'user' ? 'user' : m.role === 'err' ? 'err' : 'bot'}">${esc(m.text)}</div>`).join('')
    + (HC_BUSY ? '<div class="hc-typing">Typt…</div>' : '');
  box.scrollTop = box.scrollHeight;
  const btn = $('#hcForm button'), ta = $('#hcInput');
  if (btn) btn.disabled = HC_BUSY;
  if (ta) ta.disabled = HC_BUSY;
}

function hcTranscript() {
  return HC_MSGS.filter(m => m.role === 'user' || m.role === 'bot').slice(-12)
    .map(m => (m.role === 'user' ? 'Gebruiker: ' : 'Jij: ') + m.text).join('\n');
}

async function hcSend() {
  if (HC_BUSY) return;
  const input = $('#hcInput'); const text = (input.value || '').trim();
  if (!text) return;
  input.value = '';
  HC_MSGS.push({ role: 'user', text });
  hcAsk();
}

function hcRetryLast() {
  if ([...HC_MSGS].some(m => m.role === 'user')) hcAsk();
}

async function hcAsk() {
  const mode = aiMode();
  if (!mode) { HC_MSGS.push({ role: 'err', text: 'Hulp-chat is hier niet beschikbaar.' }); hcRender(); return; }
  HC_BUSY = true; hcRender();
  const prompt = `${hcSystemPrompt()}

${hcTranscript()}`;
  let res = null, raw = '';
  try {
    HC_CTL = new AbortController();
    if (mode === 'claude') res = await SAMPLE.json(prompt, { signal: HC_CTL.signal });
    else { raw = await serverAI(prompt, HC_CTL.signal); const a = raw.indexOf('{'), b = raw.lastIndexOf('}'); res = JSON.parse(raw.slice(a, b + 1)); }
  } catch (err) {
    HC_BUSY = false;
    const e = err && err.name === 'AbortError' ? { code: 'cancelled' } : err instanceof SyntaxError ? { code: 'invalid_json' } : (err || {});
    if (e.code === 'pw') { $('#hcPwRow').hidden = false; hcRender(); setTimeout(() => { const i = $('#hcPw'); if (i) i.focus(); }, 20); return; }
    if (e.code === 'cancelled') { hcRender(); return; }
    const msg = { not_granted: 'Je hebt Claude niet toegestaan voor deze pagina.', sampling_disabled: 'Claude is niet beschikbaar voor dit account.', rate_limited: 'Even te veel verzoeken of je tegoed is op. Probeer het later opnieuw.', session_expired: 'Log opnieuw in bij Claude en probeer het nog eens.', refused: 'Daar kon ik geen antwoord op geven.', invalid_json: 'Dat ging niet helemaal goed. Probeer het nog eens.', nofn: 'De AI-functie is niet gevonden op deze site.', srv: e.message ? 'Fout: ' + e.message : 'Geen antwoord ontvangen. Controleer de API-sleutel in de omgevingsinstellingen.' };
    HC_MSGS.push({ role: 'err', text: msg[e.code] || 'Er ging iets mis. Probeer het opnieuw.' });
    hcRender();
    return;
  }
  HC_BUSY = false;
  const reply = String((res || {}).reply || '').trim() || 'Daar kon ik geen antwoord op geven.';
  HC_MSGS.push({ role: 'bot', text: reply });
  hcRender();
}

hcEnsureUI();
