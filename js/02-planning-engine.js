/* ---------- regels ---------- */
const jobsOn=date=>D.jobs.filter(j=>j.date===date);
const jobDur=j=>(+j.duration>0?+j.duration:(TYP[j.type]?TYP[j.type].dur:30));
const jobSkill=j=>(TYP[j.type]&&TYP[j.type].skill)||'';
const skillOk=(w,j)=>{const s=jobSkill(j);return !s||(w.skills||[]).includes(s)};
/* Incidentele afwijking van de werktijd op één datum: w.overrides[datum] = {start,end,note} */
const ovr=(w,date)=>(date&&w.overrides&&w.overrides[date])||null;
function shiftOf(w,date){const o=ovr(w,date);let start=(o&&o.start)||w.start,end=(o&&o.end)||w.end;const pa=date&&D.absences?partialAbs(w,date):null;
  if(pa){if(pa.part==='laat'&&t2m(pa.time)>t2m(start))start=pa.time;if(pa.part==='vroeg'&&t2m(pa.time)<t2m(end))end=pa.time}
  return{start,end,o:o||(pa?{start,end,note:`${(ABS[pa.type]||{}).name||'Afwezig'} (${pa.part==='laat'?'begint '+pa.time:'stopt '+pa.time})`}:null),pa}}
/* Nederlandse feestdagen: op een ingeschakelde feestdag is niemand beschikbaar */
const FD_KEYS=[['nieuwjaar','Nieuwjaarsdag'],['goedevrijdag','Goede Vrijdag'],['paasdag1','Eerste Paasdag'],['paasdag2','Tweede Paasdag'],['koningsdag','Koningsdag'],['bevrijding','Bevrijdingsdag'],['hemelvaart','Hemelvaartsdag'],['pinkster1','Eerste Pinksterdag'],['pinkster2','Tweede Pinksterdag'],['kerst1','Eerste Kerstdag'],['kerst2','Tweede Kerstdag']];
const FD_STANDAARD={nieuwjaar:true,goedevrijdag:true,paasdag1:true,paasdag2:true,koningsdag:true,bevrijding:false,hemelvaart:true,pinkster1:true,pinkster2:true,kerst1:true,kerst2:true};
const fdCfg=()=>({...FD_STANDAARD,...(D.settings.feestdagen||{})});
function paasdatum(y){const a=y%19,b=Math.floor(y/100),c=y%100,d=Math.floor(b/4),e=b%4,f=Math.floor((b+8)/25),g=Math.floor((b-f+1)/3),h=(19*a+b-d-g+15)%30,i=Math.floor(c/4),k=c%4,l=(32+2*e+2*i-h-k)%7,m=Math.floor((a+11*h+22*l)/451),mo=Math.floor((h+l-7*m+114)/31),da=((h+l-7*m+114)%31)+1;return new Date(Date.UTC(y,mo-1,da))}
function feestdagenJaar(y){const p=paasdatum(y),plus=n=>{const d=new Date(p);d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10)};const kd=new Date(Date.UTC(y,3,27));if(kd.getUTCDay()===0)kd.setUTCDate(26);
  return{[`${y}-01-01`]:'nieuwjaar',[plus(-2)]:'goedevrijdag',[plus(0)]:'paasdag1',[plus(1)]:'paasdag2',[kd.toISOString().slice(0,10)]:'koningsdag',[`${y}-05-05`]:'bevrijding',[plus(39)]:'hemelvaart',[plus(49)]:'pinkster1',[plus(50)]:'pinkster2',[`${y}-12-25`]:'kerst1',[`${y}-12-26`]:'kerst2'}}
const FD_CACHE={};
function feestdagVan(date){const y=+date.slice(0,4);if(!FD_CACHE[y])FD_CACHE[y]=feestdagenJaar(y);const k=FD_CACHE[y][date];if(!k||!fdCfg()[k])return'';return FD_KEYS.find(x=>x[0]===k)[1]}
function availWhy(w,date){if((w.absent||[]).includes(date))return(w.absentNote&&w.absentNote[date])||'Afwezig';if(ovr(w,date))return'';const fdn=feestdagVan(date);if(fdn)return'Feestdag: '+fdn;if(!(w.days||[]).includes(wday(date)))return'Werkt niet op '+fdate(date,{weekday:'long'});return''}
const avail=(w,date)=>!availWhy(w,date);

/* ---------- reistijd ---------- */
const LEGS=new Map();
function hav(a,b){const R=6371,t=Math.PI/180,dl=(b.lat-a.lat)*t,dg=(b.lng-a.lng)*t;const x=Math.sin(dl/2)**2+Math.cos(a.lat*t)*Math.cos(b.lat*t)*Math.sin(dg/2)**2;return 2*R*Math.asin(Math.sqrt(x))}
const wPt=w=>({key:'W'+w.id,lat:+w.lat,lng:+w.lng});
/* Centrale regel: wanneer zijn twee locaties fysiek dezelfde plek? Eerst postcode + huisnummer, dan straat + plaats, dan coördinaten, anders het record zelf.
   Reistijd, parkeertijd, pauze, route en medewerkerselectie gebruiken allemaal deze sleutel. */
function physRawKeys(l){
  const out=[];if(!l)return out;
  const pc=String(l.postcode||'').replace(/\s/g,'').toUpperCase();
  const hn=(String(l.address||'').match(/(\d+)\s*([a-zA-Z]{0,2})(?:\s*[-\/]\s*(\d+))?\s*$/)||[]).slice(1).filter(Boolean).join('').toLowerCase();
  if(/^\d{4}[A-Z]{2}$/.test(pc)&&hn)out.push('A'+pc+'-'+hn);
  const st=String(l.address||'').trim().toLowerCase().replace(/\s+/g,' '),ct=String(l.city||'').trim().toLowerCase();
  if(st&&ct)out.push('S'+st+'|'+ct);
  if(!out.length&&isFinite(+l.lat)&&isFinite(+l.lng)&&(+l.lat||+l.lng))out.push('C'+(+l.lat).toFixed(5)+','+(+l.lng).toFixed(5));
  if(!out.length)out.push('I'+l.id);
  return out;
}
/* Locaties die een postcode+huisnummer-sleutel óf een straat+plaats-sleutel delen, zijn dezelfde fysieke plek
   (bijv. 'Stationsweg 46, 5803 AC Venray' en 'stationsweg 46, VENRAY'). Eén canonieke sleutel per plek. */
let PHYS=null,PHYS_SIG=null;/* opnieuw opgebouwd bij index() (na elke wijziging van locaties) */
function physReset(){PHYS=null;LEGS.clear()}
function physMap(){
  const locs=(typeof D!=='undefined'&&D.locations)||[];
  if(PHYS&&PHYS_SIG===locs&&PHYS.__n===locs.length)return PHYS;
  const par={},find=x=>{while(par[x]!==x){par[x]=par[par[x]];x=par[x]}return x},uni=(a,b)=>{a=find(a);b=find(b);if(a!==b){if(a<b)par[b]=a;else par[a]=b}};
  const raw={};locs.forEach(l=>{raw[l.id]=physRawKeys(l);raw[l.id].forEach(k=>{if(!(k in par))par[k]=k});for(let i=1;i<raw[l.id].length;i++)uni(raw[l.id][0],raw[l.id][i])});
  PHYS={};locs.forEach(l=>PHYS[l.id]=find(raw[l.id][0]));Object.defineProperty(PHYS,'__n',{value:locs.length});PHYS_SIG=locs;LEGS.clear();
  return PHYS;
}
function physKey(l){if(!l)return '';const m=physMap();if(m[l.id])return m[l.id];return physRawKeys(l)[0]}
function samePhysicalLocation(a,b){if(!a||!b)return false;if(a===b||a.id===b.id)return true;return physKey(a)===physKey(b)}
const lPt=l=>({key:'L'+physKey(l),lat:+l.lat,lng:+l.lng});
function leg(a,b){
  if(a.key===b.key)return{km:0,min:0};
  const k=a.key+'|'+b.key;if(LEGS.has(k))return LEGS.get(k);
  const s=D.settings;
  if(s.travelSource==='ors'&&D.ors){const v=D.ors[orsKey(a,b)];if(v){const r={km:v[0],min:Math.max(s.minTravel,Math.round(v[1])),ors:true};LEGS.set(k,r);return r}}
  const km=hav(a,b)*s.roadFactor;
  const u=Math.min(km,s.urbanKm);let min=(u/s.urbanSpeed+Math.max(km-u,0)/s.roadSpeed)*60;
  min=Math.max(s.minTravel,min);const r={km,min:Math.round(min)};LEGS.set(k,r);return r;
}

/* ---------- reistijdbron: schatting of OpenRouteService (echte rijtijden, via /api/reistijden) ---------- */
const orsKey=(a,b)=>`${(+a.lat).toFixed(5)},${(+a.lng).toFixed(5)}>${(+b.lat).toFixed(5)},${(+b.lng).toFixed(5)}`;
const useORS=()=>D.settings.travelSource==='ors';
function orsPointsFor(dates){
  const pts=new Map(),add=p=>{if(isFinite(+p.lat)&&isFinite(+p.lng))pts.set(`${(+p.lat).toFixed(5)},${(+p.lng).toFixed(5)}`,{lat:+p.lat,lng:+p.lng})};
  D.workers.forEach(w=>add(w));
  const ds=dates?new Set(dates):null,today=todayIso();
  D.jobs.forEach(j=>{if(ds?ds.has(j.date):j.date>=today){const l=LOC[j.locationId];if(l)add(l)}});
  return[...pts.values()];
}
function orsMissing(pts){let n=0;const c=D.ors||{};for(const a of pts)for(const b of pts){if(a===b)continue;if(!c[orsKey(a,b)])n++}return n}
let ORSBUSY=false;
async function fetchORS(dates,opts={}){
  const q=!!opts.quiet,say=m=>{if(!q)toast(m)};
  if(!SERVER){say('OpenRouteService werkt op een gehoste versie van deze app, met ORS_API_KEY in de omgevingsinstellingen.');return{got:0}}
  if(ORSBUSY)return{got:0};const pts=orsPointsFor(dates);if(pts.length<2){say('Er zijn nog geen locaties om rijtijden voor op te halen.');return{got:0}}
  D.ors=D.ors||{};const B=40,blocks=[];
  for(let i=0;i<pts.length;i+=B)for(let j=0;j<pts.length;j+=B){const I=pts.slice(i,i+B),J=pts.slice(j,j+B);if(I.some(a=>J.some(b=>a!==b&&!D.ors[orsKey(a,b)])))blocks.push([I,J])}
  if(!blocks.length){say('Alle rijtijden zijn al opgehaald.');return{got:0}}
  ORSBUSY=true;let done=0,got=0;
  try{
    for(const [I,J] of blocks){
      say(`Rijtijden ophalen bij OpenRouteService… ${done+1} van ${blocks.length}`);if(opts.onProgress)opts.onProgress(done+1,blocks.length);
      const locs=[],ix=p=>{let k=locs.indexOf(p);if(k<0){locs.push(p);k=locs.length-1}return k};
      const src=I.map(ix),dst=J.map(ix);
      const d=await api('/api/reistijden',{method:'POST',body:JSON.stringify({locations:locs.map(p=>[p.lng,p.lat]),sources:src,destinations:dst})});
      I.forEach((a,r)=>J.forEach((b,c)=>{if(a===b)return;const sec=d.durations&&d.durations[r]&&d.durations[r][c],km=d.distances&&d.distances[r]&&d.distances[r][c];if(sec!=null&&km!=null){D.ors[orsKey(a,b)]=[Math.round(km*10)/10,Math.round(sec/6)/10];got++}}));
      done++;if(done<blocks.length)await new Promise(r=>setTimeout(r,1600));
    }
    D.orsAt=Date.now();LEGS.clear();save();if(!q){render();toast(`${got} rijtijden opgehaald bij OpenRouteService. Klik op Automatisch plannen om de planning erop af te stemmen.`)}return{got};
  }catch(e){
    save();if(q)return{got,error:e};render();
    if(e.code==='pw'){askPw(()=>fetchORS(dates));return{got}}
    toast((done?`${done} van ${blocks.length} delen opgehaald. `:'')+(e.code==='nofn'?'De functie /api/reistijden is niet gevonden. Deploy de site via GitHub, inclusief netlify/functions/reistijden.mjs.':(e.message||'OpenRouteService gaf geen antwoord.'))+' Ontbrekende rijtijden worden geschat.');return{got,error:e};
  }finally{ORSBUSY=false}
}
/* ---------- PDOK: exacte posities van adressen (via /api/adres) ---------- */
const needsPdok=l=>!!l&&l.geo!=='manual'&&l.geo!=='pdok'&&(!!l.address||String(l.postcode||'').replace(/\s/g,'').length===6);
function pdokQuery(l){const pc=String(l.postcode||'').replace(/\s/g,'').toUpperCase();return l.address?{q:[l.address,pc,l.city].filter(Boolean).join(' '),type:'adres'}:{q:pc,type:'postcode'}}
async function pdokLocations(locs,onProgress){
  const todo=locs.filter(needsPdok),fail=[];let ok=0;
  for(let i=0;i<todo.length;i+=20){
    const part=todo.slice(i,i+20);if(onProgress)onProgress(i,todo.length);
    const d=await api('/api/adres',{method:'POST',body:JSON.stringify({items:part.map(l=>({id:l.id,...pdokQuery(l)}))})});
    for(const r of d.results||[]){
      const l=part.find(x=>x.id===r.id);if(!l)continue;
      const a=normTxt(l.city),b=normTxt(r.city),cityOk=!a||!b||a===b||a.includes(b)||b.includes(a);
      if(r.ok&&cityOk&&r.lat>50&&r.lat<54&&r.lng>3&&r.lng<8){l.lat=r.lat;l.lng=r.lng;l.geo='pdok';l.pdokLabel=r.label;delete l.pdokFail;if(!l.postcode&&r.postcode)l.postcode=r.postcode;ok++}
      else{l.pdokFail=r.ok?`PDOK vond "${r.label}", in een andere plaats`:(r.error||'Niet gevonden');fail.push(l)}
    }
  }
  if(onProgress)onProgress(todo.length,todo.length);
  LEGS.clear();return{ok,fail,total:todo.length};
}
function pdokAfterSave(loc){
  if(!SERVER||!needsPdok(loc))return;
  pdokLocations([loc]).then(r=>{save();render();toast(r.ok?`Exacte positie gevonden via PDOK: ${loc.pdokLabel}.`:'PDOK kon dit adres niet vinden; de geschatte positie blijft staan.')})
    .catch(e=>{if(e&&e.code==='pw')askPw(()=>pdokAfterSave(loc))});
}
async function pdokImprove(){
  if(!SERVER){toast('PDOK werkt op een gehoste versie van deze app.');return}
  const locs=D.locations.filter(needsPdok);if(!locs.length){toast('Alle locaties hebben al een exacte positie.');return}
  try{const r=await pdokLocations(locs,(a,b)=>toast(`Posities opzoeken via PDOK… ${a} van ${b}`));save();render();
    toast(`${r.ok} van ${r.total} locaties hebben nu een exacte positie.${r.fail.length?` ${r.fail.length} niet gevonden; controleer het adres (zie kolom Positie).`:''}${useORS()&&r.ok?' Haal daarna de rijtijden opnieuw op.':''}`)}
  catch(e){save();render();if(e&&e.code==='pw'){askPw(pdokImprove);return}toast(apiErr(e))}
}
async function withPw(fn){
  try{return await fn()}catch(e){
    if(!(e&&e.code==='pw'))throw e;
    // Intussen al een (nieuw) wachtwoord ingevuld, bijv. in een ander verzoek of tabblad: gewoon opnieuw proberen
    if(getPw()&&getPw()!==e.used){try{return await fn()}catch(e2){if(!(e2&&e2.code==='pw'))throw e2;e=e2}}
    if(!getPw()&&await peerPw()){try{return await fn()}catch(e2){if(!(e2&&e2.code==='pw'))throw e2;e=e2}}
    if(e.used)pwForget(e.used);
    if(!await askPw())throw e;
    return await fn()}}
/* Na een Excel-import: exacte posities -> echte rijtijden -> planning, met voortgang */
async function importPipeline(ds,newLocs,msg){
  const steps=[['pdok','Exacte posities opzoeken via PDOK'],['ors','Echte rijtijden ophalen via OpenRouteService'],['plan','Planning maken']];
  const st={pdok:'wacht',ors:useORS()?'wacht':'uit',plan:'wacht'},info={};
  const lab={wacht:'Wacht…',bezig:'Bezig…',klaar:'Klaar',fout:'Niet gelukt',uit:'Overgeslagen'};
  const show=()=>{FORM=null;$('#modal').innerHTML=`<div class="dlg" role="dialog" aria-modal="true" aria-labelledby="ipT" style="width:min(560px,100%)"><h3 id="ipT">Import verwerken</h3><p class="note">${esc(msg)}</p>
    <ol class="steps">${steps.map(([k,l])=>`<li class="st-${st[k]}"><b>${l}</b><span>${esc(info[k]||lab[st[k]])}</span></li>`).join('')}</ol>
    <p class="hint">Dit venster sluit vanzelf en toont daarna het importlog.</p></div>`;$('#modal').hidden=false};
  const run=async(k,fn)=>{st[k]='bezig';show();try{await withPw(fn);st[k]='klaar'}catch(e){st[k]='fout';info[k]=apiErr(e)+' De app rekent hier verder met de schatting.'}show()};
  await run('pdok',async()=>{
    const locs=[...new Set([...newLocs,...D.locations.filter(l=>D.jobs.some(j=>j.locationId===l.id&&ds.includes(j.date)))])].filter(needsPdok);
    if(!locs.length){info.pdok='Alle posities waren al exact';return}
    const r=await pdokLocations(locs,(a,b)=>{info.pdok=`${a} van ${b} adressen…`;show()});
    info.pdok=`${r.ok} van ${r.total} adressen exact gevonden${r.fail.length?`; ${r.fail.length} niet gevonden, daar blijft de geschatte positie`:''}`;save()});
  if(useORS())await run('ors',async()=>{const r=await fetchORS(ds,{quiet:true,onProgress:(a,b)=>{info.ors=`Deel ${a} van ${b}…`;show()}});if(r.error)throw r.error;info.ors=r.got?`${r.got} rijtijden opgehaald`:'Alle rijtijden waren al bekend'});
  else info.ors='Staat uit (Instellingen > Bron voor reistijden)';
  await run('plan',async()=>{replan(ds);info.plan=`${ds.length} dag(en) gepland`});
  await new Promise(r=>setTimeout(r,900));
  toast(msg+'.');openLog();
}

function orsChip(date,rows){
  if(!useORS())return'';const pts=orsPointsFor([date]);const miss=orsMissing(pts);
  return miss?`<button class="btn sm" data-act="orsfetch" data-date="${date}" title="Voor ${miss} trajecten is nog geen echte rijtijd bekend; daar wordt geschat">${I.route} ${miss} rijtijden ophalen</button>`:'<span class="chip ok" title="Rijtijden van OpenRouteService">Echte rijtijden</span>';
}

/* ---------- afwezigheid: soorten, registraties, verlofkalender en saldo ---------- */
const ABS_TYPES=[
  {id:'vakantie',name:'Vakantie',short:'V',leave:true},
  {id:'vrij',name:'Vrije dag',short:'VD',leave:true},
  {id:'ziek',name:'Ziek',short:'Z'},
  {id:'training',name:'Training / cursus',short:'T'},
  {id:'bijzonder',name:'Bijzonder verlof',short:'B'},
  {id:'arts',name:'Dokter / tandarts',short:'D'},
  {id:'overig',name:'Overig',short:'O'}];
const ABS=Object.fromEntries(ABS_TYPES.map(t=>[t.id,t]));
const absVar=t=>`var(--abs-${ABS[t]?t:'overig'})`;
function absDates(a){const out=[];for(let d=a.from,n=0;d<=a.to&&n<400;d=addDays(d,1),n++)out.push(d);return out}
function migrateAbsences(){
  D.absences=[];
  for(const w of D.workers){const ds=[...new Set(w.absent||[])].sort();let cur=null;
    for(const d of ds){const note=(w.absentNote||{})[d]||'',type=/ziek/i.test(note)?'ziek':'overig';
      if(cur&&addDays(cur.to,1)===d&&cur.type===type)cur.to=d;
      else{cur={id:uid('a'),wid:w.id,type,from:d,to:d,part:'',time:'',note:type==='overig'&&note&&note!=='Afwezig'?note:'',at:Date.now()};D.absences.push(cur)}}}
}
function syncAbsences(){
  const by={};for(const a of D.absences||[]){if(a.part)continue;(by[a.wid]=by[a.wid]||[]).push(a)}
  for(const w of D.workers){w.absent=[];w.absentNote={};
    for(const a of by[w.id]||[])for(const d of absDates(a)){if(!w.absent.includes(d))w.absent.push(d);w.absentNote[d]=(ABS[a.type]||ABS.overig).name}
    w.absent.sort()}
}
const partialAbs=(w,date)=>(D.absences||[]).find(a=>a.wid===w.id&&a.part&&a.from<=date&&a.to>=date);
function removeAbsenceDates(wid,from,to){const out=[];
  for(const a of D.absences||[]){if(a.wid!==wid||a.part||a.to<from||a.from>to){out.push(a);continue}
    if(a.from<from)out.push({...a,id:uid('a'),to:addDays(from,-1)});if(a.to>to)out.push({...a,id:uid('a'),from:addDays(to,1)})}
  D.absences=out;
}
function absWorkdays(a,w,year){let n=0;for(const d of absDates(a)){if(year&&d.slice(0,4)!==String(year))continue;if((w.days||[]).includes(wday(d)))n+=a.part?.5:1}return n}
function leaveBalance(w,year){const recs=(D.absences||[]).filter(a=>a.wid===w.id&&ABS[a.type]&&ABS[a.type].leave);
  const today=todayIso();let used=0,planned=0;
  for(const a of recs)for(const d of absDates(a)){if(d.slice(0,4)!==String(year)||!(w.days||[]).includes(wday(d)))continue;const v=a.part?.5:1;if(d<today)used+=v;else planned+=v}
  const total=+w.leaveDays||0;return{used,planned,total,left:total?total-used-planned:null}}
function absImpact(wid,from,to){const ids=[];for(let d=from;d<=to;d=addDays(d,1)){const P=D.plans[d];((P&&P.routes&&P.routes[wid])||[]).forEach(id=>{if(JOB[id])ids.push(id)})}return ids}
function absPeriod(a){const p=a.from===a.to?fdate(a.from,{weekday:'short',day:'numeric',month:'short'}):`${fdate(a.from,{day:'numeric',month:'short'})} t/m ${fdate(a.to,{day:'numeric',month:'short',year:a.from.slice(0,4)!==a.to.slice(0,4)?'numeric':undefined})}`;
  return p+(a.part?` · ${a.part==='laat'?'begint om '+a.time:'stopt om '+a.time}`:'')}
const absChip=a=>`<span class="abschip" style="--ac:${absVar(a.type)}">${esc(ABS[a.type]?ABS[a.type].name:'Afwezig')}</span>`;

function viewAbsence(){
  const ym=S.absMonth||S.date.slice(0,7),[y,m]=ym.split('-').map(Number),first=`${ym}-01`,n=new Date(y,m,0).getDate(),today=todayIso();
  const days=[];for(let i=0;i<n;i++)days.push(addDays(first,i));
  const wdL=['zo','ma','di','wo','do','vr','za'];
  const head=days.map(d=>{const wd=wday(d);return`<th class="cal-d${wd===0||wd===6?' we':''}${d===today?' today':''}" title="${esc(fdate(d,{weekday:'long',day:'numeric',month:'long'}))}"><span>${wdL[wd]}</span>${+d.slice(8)}</th>`}).join('');
  const rows=D.workers.map(w=>{
    const cells=days.map(d=>{const wd=wday(d),works=(w.days||[]).includes(wd),full=(D.absences||[]).find(a=>a.wid===w.id&&!a.part&&a.from<=d&&a.to>=d),pa=partialAbs(w,d),cls=`cal-c${wd===0||wd===6?' we':''}${d===today?' today':''}`;
      const tip=x=>`${w.name}: ${ABS[x.type]?ABS[x.type].name:''} ${absPeriod(x)}${x.note?' – '+x.note:''}`;
      if(full)return`<td class="${cls} has" style="--ac:${absVar(full.type)}" data-act="absedit" data-id="${full.id}" title="${esc(tip(full))}"><i>${esc(ABS[full.type]?ABS[full.type].short:'?')}</i></td>`;
      if(pa)return`<td class="${cls} half" style="--ac:${absVar(pa.type)}" data-act="absedit" data-id="${pa.id}" title="${esc(tip(pa))}"><i>${esc(ABS[pa.type]?ABS[pa.type].short:'?')}</i></td>`;
      if(!works&&!ovr(w,d))return`<td class="${cls} cal-off" title="${esc(w.name)} werkt niet op ${wdL[wd]}"></td>`;
      return`<td class="${cls}" data-act="absnew" data-wid="${w.id}" data-date="${d}" title="Afwezigheid registreren voor ${esc(w.name)} op ${esc(fdate(d,{weekday:'short',day:'numeric',month:'short'}))}"></td>`}).join('');
    return`<tr><td class="wk"><i class="dot" style="background:${wc(w)}"></i> ${esc(w.name)}</td>${cells}</tr>`}).join('');
  const legend=ABS_TYPES.map(t=>`<span><i class="lgabs" style="--ac:${absVar(t.id)}">${t.short}</i>${t.name}</span>`).join('')+'<span><i class="lgabs half" style="--ac:var(--muted)"></i>Deel van de dag</span>';
  const scope=S.absScope||'komend',fw=S.absW||'',ft=S.absT||'';
  const list=(D.absences||[]).filter(a=>WRK[a.wid]&&(!fw||a.wid===fw)&&(!ft||a.type===ft)&&(scope==='alle'||(scope==='komend'?a.to>=today:a.to<today)))
    .sort((a,b)=>scope==='verleden'?b.from.localeCompare(a.from):a.from.localeCompare(b.from));
  const lrows=list.map(a=>{const w=WRK[a.wid],imp=a.part?[]:absImpact(a.wid,a.from,a.to).filter(id=>JOB[id].date>=today);
    return`<tr><td><b style="display:flex;gap:7px;align-items:center"><i class="dot" style="background:${wc(w)}"></i>${esc(w.name)}</b></td><td>${absChip(a)}</td><td class="mono small">${esc(absPeriod(a))}</td><td class="mono">${absWorkdays(a,w)} ${absWorkdays(a,w)===1?'werkdag':'werkdagen'}</td><td class="small">${esc(a.note||'')}</td>
      <td>${imp.length?`<button class="btn sm" data-act="absredis" data-id="${a.id}" title="Deze afspraken staan nog bij ${esc(w.name)}">${I.auto} ${imp.length} afspraken herverdelen</button>`:'<span class="muted small">—</span>'}</td>
      <td class="act"><button class="btn ghost" data-act="absedit" data-id="${a.id}" aria-label="Bewerken">${I.edit}</button></td></tr>`}).join('');
  const yr=+ym.slice(0,4);
  const bal=D.workers.map(w=>{const b=leaveBalance(w,yr);const pct=b.total?Math.min(100,Math.round((b.used+b.planned)/b.total*100)):0;
    return`<tr><td><b style="display:flex;gap:7px;align-items:center"><i class="dot" style="background:${wc(w)}"></i>${esc(w.name)}</b></td><td class="mono">${b.total||'<span class="muted">niet ingesteld</span>'}</td><td class="mono">${b.used}</td><td class="mono">${b.planned}</td><td class="mono">${b.left==null?'—':`<b style="color:var(--${b.left<0?'bad':'ink'})">${b.left}</b>`}</td><td style="min-width:120px">${b.total?`<div class="bar"><i style="width:${pct}%"></i></div>`:''}</td></tr>`}).join('');
  const sel=(id,act,opts,val)=>`<select class="mini" id="${id}" data-absf="${act}">${opts.map(([v,l])=>`<option value="${esc(v)}"${v===val?' selected':''}>${esc(l)}</option>`).join('')}</select>`;
  return`<section class="panel sec"><div class="toolbar"><h2>Verlofkalender</h2><div class="row"><button class="iconbtn" data-act="absmonth" data-d="-1" aria-label="Vorige maand"><svg class="ic" viewBox="0 0 16 16"><path d="M10 3 5 8l5 5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg></button><b style="font:600 17px var(--f-disp);min-width:9em;text-align:center">${esc(fdate(first,{month:'long',year:'numeric'}))}</b><button class="iconbtn" data-act="absmonth" data-d="1" aria-label="Volgende maand"><svg class="ic" viewBox="0 0 16 16"><path d="m6 3 5 5-5 5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg></button></div><span class="sp"></span><button class="btn primary" data-act="absnew">${I.plus} Afwezigheid registreren</button></div>
    <div class="cal-wrap"><table class="cal"><thead><tr><th class="wk">Medewerker</th>${head}</tr></thead><tbody>${rows}</tbody></table></div>
    <div class="legend abslegend">${legend}</div><p class="hint" style="margin:0">Klik op een lege dag om afwezigheid te registreren, of op een gekleurde dag om die te wijzigen. Gestreepte dagen zijn vaste vrije dagen van de medewerker.</p></section>
  <section class="panel sec"><div class="toolbar"><h2>Registraties</h2><span class="sp"></span>${sel('absW','w',[['','Alle medewerkers'],...D.workers.map(w=>[w.id,w.name])],fw)}${sel('absT','t',[['','Alle soorten'],...ABS_TYPES.map(t=>[t.id,t.name])],ft)}<div class="seg">${[['komend','Komend'],['verleden','Verleden'],['alle','Alles']].map(([k,l])=>`<button data-act="absscope" data-k="${k}" aria-pressed="${scope===k}">${l}</button>`).join('')}</div></div>
    ${lrows?`<div class="tbl-wrap"><table><thead><tr><th>Medewerker</th><th>Soort</th><th>Periode</th><th>Duur</th><th>Opmerking</th><th>Afspraken</th><th></th></tr></thead><tbody>${lrows}</tbody></table></div>`:'<p class="empty">Geen registraties in deze selectie.</p>'}</section>
  <section class="panel sec"><div class="toolbar"><h2>Verlofsaldo ${yr}</h2><span class="sp"></span><span class="small muted">Vakantie en vrije dagen, in werkdagen. Stel het aantal verlofdagen per jaar in bij Medewerkers.</span></div>
    <div class="tbl-wrap"><table><thead><tr><th>Medewerker</th><th>Recht</th><th>Opgenomen</th><th>Gepland</th><th>Resterend</th><th></th></tr></thead><tbody>${bal}</tbody></table></div></section>`;
}
let ABSPEND=null;
function openAbs(id,preset={}){
  const a=id?(D.absences||[]).find(x=>x.id===id):null;if(id&&!a)return;
  const v=a?{...a}:{wid:preset.wid||(D.workers[0]||{}).id,type:preset.type||'vakantie',from:preset.date||S.date,to:preset.date||S.date,part:'',time:'',note:''};
  openForm({title:a?'Afwezigheid wijzigen':'Afwezigheid registreren',okLabel:'Opslaan',
    note:'Hele dagen maken de medewerker niet beschikbaar voor de planning. "Later beginnen" of "Eerder stoppen" past alleen de werktijd van die dag(en) aan.',
    fields:[{k:'wid',label:'Medewerker',type:'select',options:D.workers.map(w=>[w.id,w.name])},{k:'type',label:'Soort',type:'select',options:ABS_TYPES.map(t=>[t.id,t.name])},
      {k:'from',label:'Vanaf',type:'date',req:1},{k:'to',label:'Tot en met',type:'date',req:1},
      {k:'part',label:'Duur',type:'select',options:[['','Hele dag(en)'],['laat','Later beginnen (deel van de dag)'],['vroeg','Eerder stoppen (deel van de dag)']]},{k:'time',label:'Tijd (bij deel van de dag)',type:'time'},
      {k:'note',label:'Opmerking (niet bij ziekte: geen reden of diagnose vastleggen)',wide:1,ph:'bijv. vakantie Spanje, cursus coating'}],values:v,
    onSave:f=>{
      if(f.to<f.from)return'"Tot en met" moet op of na "Vanaf" liggen.';
      if((new Date(f.to)-new Date(f.from))/864e5>366)return'Kies een periode van maximaal een jaar.';
      if(f.part&&!f.time)return'Vul de tijd in waarop de medewerker begint of stopt.';
      if(!f.part)f.time='';
      if(f.type==='ziek')f.note='';
      const clash=(D.absences||[]).find(x=>x.id!==(a&&a.id)&&x.wid===f.wid&&!x.part&&!f.part&&x.from<=f.to&&x.to>=f.from);
      if(clash)return`Overlapt met ${ABS[clash.type].name} (${absPeriod(clash)}). Pas die registratie aan of kies een andere periode.`;
      const rec={...(a||{id:uid('a'),at:Date.now()}),...f};
      const imp=f.part?[]:absImpact(f.wid,f.from,f.to).filter(id=>JOB[id].date>=todayIso());
      if(imp.length){ABSPEND={rec,old:a};setTimeout(()=>absChoice(rec,imp.length),0);return''}
      absStore(rec,a);return'';
    },
    onDelete:a?()=>{absDelete(a)}:null,delNote:a?'De medewerker is daarna op deze dag(en) weer beschikbaar.':''});
}
function absStore(rec,old){
  D.absences=(D.absences||[]).filter(x=>x.id!==rec.id).concat(rec);syncAbsences();
  const ds=[];const lo=old&&old.from<rec.from?old.from:rec.from,hi=old&&old.to>rec.to?old.to:rec.to;for(let d=lo;d<=hi;d=addDays(d,1))ds.push(d);
  replan(ds.filter(d=>D.plans[d]||jobsOn(d).length));
  toast(`${ABS[rec.type].name} geregistreerd voor ${WRK[rec.wid].name}: ${absPeriod(rec)}.`);
}
function absChoice(rec,n){
  const w=WRK[rec.wid];FORM=null;
  $('#modal').innerHTML=`<div class="dlg" role="dialog" aria-modal="true" aria-labelledby="acT" style="width:min(560px,100%)"><h3 id="acT">${esc(ABS[rec.type].name)}: ${esc(w.name)}</h3>
    <p>${esc(absPeriod(rec))}. Op deze dag(en) staan nog <b>${n} ${n===1?'afspraak':'afspraken'}</b> bij ${esc(w.name.split(' ')[0])}.</p>
    <div class="dlg-foot" style="flex-wrap:wrap"><button class="btn" data-act="dlgx">Annuleren</button><span class="sp"></span><button class="btn" data-act="absgo" data-mode="only">Alleen registreren</button><button class="btn primary" data-act="absgo" data-mode="redis">${I.auto} Registreren en herverdelen</button></div>
    <p class="hint">Herverdelen zet de afspraken bij collega's, zonder hun planning om te gooien, en toont daarna een overzicht met een AI-plan voor wat niet past. Bij "Alleen registreren" blijven de afspraken voorlopig staan en zie je ze rood in de planning.</p></div>`;
  $('#modal').hidden=false;
}
function absDelete(a){
  const imp=!a.part&&(D.sickLog||[]).some(x=>x.wid===a.wid&&Object.keys(x.orig||{}).some(d=>d>=a.from&&d<=a.to));
  if(imp){setTimeout(()=>{openUnsick(a.wid);const f=$('#f_from'),t=$('#f_to');if(f)f.value=a.from;if(t)t.value=a.to},0);return}
  D.absences=(D.absences||[]).filter(x=>x.id!==a.id);syncAbsences();
  const ds=absDates(a).filter(d=>D.plans[d]||jobsOn(d).length);replan(ds);toast(`Registratie verwijderd; ${WRK[a.wid]?WRK[a.wid].name:'de medewerker'} is weer beschikbaar.`);
}

/* ---------- dagsimulatie ---------- */
/* Pauze: met een 'Pauze uiterlijk' moet de pauze er zijn. Lukt dat niet op een passend moment, dan wordt hij op het eerste moment na 'Pauze vanaf' geforceerd. */
function simulate(w,ids,date){
  const r=simulateBasis(w,ids,date,false);
  const dt=date||(ids.length&&JOB[ids[0]]?JOB[ids[0]].date:null),pz=((D.plans[dt]&&D.plans[dt].pauze)||{})[w.id]||{};
  const tot=pz.tot!=null&&pz.tot!==''?pz.tot:D.settings.pauseTot,pm=pz.min!=null&&pz.min!==''?+pz.min:(+D.settings.pauseMin||0);
  if(tot&&pm>0&&r.stops.length&&!r.seg.some(x=>x.k==='pause'))return simulateBasis(w,ids,date,true);
  return r;
}
function simulateBasis(w,ids,date,force){
  const dt=date||(ids.length&&JOB[ids[0]]?JOB[ids[0]].date:null),sh=shiftOf(w,dt);
  const st=D.settings,start=t2m(sh.start)??480,end=t2m(sh.end)??1020;
  /* Pauze per medewerker en per dag: duur, startvenster en eventueel een vastgezet startmoment; anders de algemene instellingen */
  const pz=((D.plans[dt]&&D.plans[dt].pauze)||{})[w.id]||{};
  const pAt=t2m(pz.from)??t2m(st.pauseAt)??720,pTot=t2m(pz.tot)??t2m(st.pauseTot),pm=pz.min!=null&&pz.min!==''?(+pz.min||0):(+st.pauseMin||0);
  const vast=t2m(pz.vast);
  let t=start,pos=wPt(w),km=0,trav=0,wait=0,serv=0,pauseDone=pm<=0||vast!=null,late=0,cur=null,depart=start,lastEnd=start;
  let vastDone=vast==null||pm<=0,vastMissed=false;
  if(st.startAtFirst!==false&&ids.length){const j0=JOB[ids[0]],l0=j0&&LOC[j0.locationId];if(l0){const pf0=(D.plans[dt]&&D.plans[dt].prefs||{})[ids[0]];let a0=t2m(j0.from);if(pf0!=null&&(a0==null||pf0>a0))a0=pf0;const arr=Math.max(start,a0??start);depart=arr-leg(pos,lPt(l0)).min-(+st.parkMin||0);const mp=st.maxPreTravel==null||st.maxPreTravel===''?60:+st.maxPreTravel;depart=Math.max(depart,start-mp);t=depart}}
  const seg=[],stops=[],lateJobs=[],skillBad=[];
  const pause=()=>{seg.push({k:'pause',a:t,b:t+pm});t+=pm;pauseDone=true};
  /* Twee losse regels: (1) met een pauzevenster ('pauze uiterlijk') is een pauze vereist zodra er gewerkt wordt na 'pauze vanaf';
     (2) zonder venster is een pauze vereist bij een werkdag langer dan 'pauzeMinDay' (standaard 5,5 uur). */
  let jobsEnd=start;
  const pauseRequired=te=>pm>0&&(pTot!=null?te>pAt:te-start>(+st.pauseMinDay||330));
  /* Vastgezette pauze: een rit, wachttijd of klus die over het vaste startmoment heen zou lopen, begint pas na de pauze */
  const gate=d=>{if(vastDone)return;if(t>=vast+pm){vastDone=true;vastMissed=true;return}if(t+d<=vast)return;if(t<vast){seg.push({k:'wait',a:t,b:vast});wait+=vast-t;if(cur)cur.wait+=vast-t;t=vast}if(t<vast+pm){seg.push({k:'pause',a:t,b:vast+pm});t=vast+pm}vastDone=true};
  /* Pauze is flexibel: alleen nemen als de volgende klussen daardoor niet buiten hun tijdvak vallen */
  const pauseFits=(i,t0,p0)=>{let tt=t0+pm,pp=p0;for(let k=i;k<Math.min(ids.length,i+5);k++){const jj=JOB[ids[k]],ll=jj&&LOC[jj.locationId];if(!ll)continue;const q=lPt(ll);if(q.key!==pp.key){tt+=leg(pp,q).min+(+st.parkMin||0);pp=q}const a=t2m(jj.from),b=t2m(jj.to);if(a!=null&&tt<=a)return true;tt+=jobDur(jj);if(b!=null&&tt>b+.5)return false}return true};
  for(let i=0;i<ids.length;i++){const id=ids[i];
    const j=JOB[id];if(!j)continue;const l=LOC[j.locationId];if(!l)continue;
    if(!skillOk(w,j))skillBad.push(id);
    const p=lPt(l);
    /* Pauze alleen tussen bezoeken, nooit tussen auto's van één bezoek */
    const nv=i===0||visitOf(ids[i-1])!==visitOf(id);
    const same=p.key===pos.key;
    if(same&&cur&&cur.loc.id!==l.id){
      /* Zelfde fysieke plek, ander locatierecord (bijv. parkeergarage en hoofdingang): apart blok, 0 min reizen en 0 min parkeren */
      if(!pauseDone&&t>=pAt&&nv&&pauseFits(i,t,pos))pause();
      cur={loc:l,arrive:t,travel:0,km:0,jobs:[],start:null,end:null,wait:0,late:false,samePlace:true};stops.push(cur);
    }
    if(!same){
      /* Pauze alleen als de volgende klussen daardoor niet te laat komen; anders een pauze later op de dag */
      if(!pauseDone&&stops.length&&t>=pAt&&nv&&pauseFits(i,t,pos))pause();
      const g=leg(pos,p),mins=g.min+(+st.parkMin||0);
      gate(mins);
      seg.push({k:'drive',a:t,b:t+mins,km:g.km});t+=mins;km+=g.km;trav+=mins;pos=p;
      cur={loc:l,arrive:t,travel:mins,km:g.km,jobs:[],start:null,end:null,wait:0,late:false};stops.push(cur);
    }
    const pf=(D.plans[dt]&&D.plans[dt].prefs||{})[id];let ws=t2m(j.from);if(pf!=null&&(ws==null||pf>ws))ws=pf;const we=t2m(j.to);
    if(ws!=null&&t<ws)gate(ws-t);
    if(ws!=null&&t<ws){
      /* Wachten op een tijd: de pauze valt in die wachttijd (wordt getekend), mits die binnen het pauzevenster past */
      const pStart=Math.max(t,pAt);
      if(!pauseDone&&pm>0&&nv&&pStart+pm<=ws&&(pTot==null||pStart<=pTot)){
        if(pStart>t){seg.push({k:'wait',a:t,b:pStart});wait+=pStart-t;cur.wait+=pStart-t;t=pStart}
        pause();
      }
      seg.push({k:'wait',a:t,b:ws});wait+=ws-t;cur.wait+=ws-t;t=ws}
    /* Geen pauze tussen auto's van hetzelfde bezoek: de pauze valt alleen bij een nieuwe locatie (rit) of in een wachttijd */
    /* Alleen een tijd (zonder "tot"): exacte starttijd, te laat als de medewerker na die tijd start */
    /* Vaste pauze: het hele bezoek moet ervóór of erná passen, nooit erdoorheen */
    if(!cur||!cur.jobs.length){let vd=0;const v0=visitOf(id);for(let k=i;k<ids.length&&visitOf(ids[k])===v0&&JOB[ids[k]]&&JOB[ids[k]].locationId===j.locationId;k++)vd+=jobDur(JOB[ids[k]]);gate(vd)}
    const d=jobDur(j),s=t,e=t+d,exact=ws!=null&&we==null,lateStart=exact&&s>ws+.5,isLate=lateStart||(we!=null&&e>we+.5);
    seg.push({k:'job',a:s,b:e,id,late:isLate,ls:lateStart,vt:(pf!=null&&ws===pf)?pf:null});serv+=d;t=e;
    if(isLate){late+=lateStart?s-ws:e-we;lateJobs.push(id);cur.late=true}
    cur.jobs.push(id);if(cur.start==null)cur.start=s;cur.end=e;
  }
  if(stops.length){
    if(!vastDone){if(t>vast+.5)vastMissed=true;if(t<vast){seg.push({k:'wait',a:t,b:vast});wait+=vast-t;t=vast}if(t<vast+pm){seg.push({k:'pause',a:t,b:vast+pm});t=vast+pm}vastDone=true}
    /* Vrije ruimte na het laatste bezoek telt mee als plek voor de pauze, als de pauze vereist is (pauzeRequired).
       Met een pauzevenster: start op max(einde laatste bezoek, 'pauze vanaf') en uiterlijk op 'pauze uiterlijk'. Zonder venster: direct na het laatste bezoek.
       Nooit buiten werktijd; een bezoek gaat altijd voor. */
    jobsEnd=t;
    if(!pauseDone&&pauseRequired(t)){
      const ps=pTot!=null?Math.max(t,pAt):t;
      const back=st.endAtLast===true?ps+pm:ps+pm+leg(pos,wPt(w)).min;
      if((pTot==null||ps<=pTot)&&back<=end+.5){if(ps>t){seg.push({k:'wait',a:t,b:ps});wait+=ps-t;t=ps}pause()}
    }
    lastEnd=t;
    const g=leg(pos,wPt(w));seg.push({k:'return',a:t,b:t+g.min,km:g.km});t+=g.min;km+=g.km;trav+=g.min;
  }
  const finish=stops.length?t:start;
  const endRef=st.endAtLast===true&&stops.length?lastEnd:finish;
  /* Pauze niet gepland: er is een pauze ingesteld, de dag is lang genoeg of er is een pauzevenster, maar de pauze paste nergens zonder een bezoek te laat of buiten werktijd te maken */
  const pauseMissing=pm>0&&vast==null&&stops.length>0&&!seg.some(x=>x.k==='pause')&&pauseRequired(jobsEnd);
  return{seg,stops,km,trav,wait,serv,start,end,depart,finish,over:Math.max(0,endRef-end),late,lateJobs,skillBad,n:ids.length,pauseMissing,vastMissed};
}
/* Kostenfunctie (punten): reistijd incl. parkeren 1/min + vermijdbare wachttijd tussen eerste en laatste bezoek 1/min
   + overwerk 10/min + niet-geplande verplichte pauze 300 + km × 'Weging kilometers' (Beheer). Niet meegeteld: tijd vóór het eerste
   of na het laatste bezoek en de pauze zelf. */
const W_OVER=10,W_PAUSE=300,W_MOVE=10;
function waitBetween(s){const js=s.seg.filter(x=>x.k==='job');if(js.length<2)return 0;const a=js[0].a,b=js[js.length-1].a;let t=0;for(const x of s.seg)if(x.k==='wait'&&x.a>=a-.01&&x.b<=b+.01)t+=x.b-x.a;return t}
const npOf=s=>s.stops.length?s.trav+waitBetween(s):0;
let COST_MODE='full';/* 'travel' alleen voor een alternatieve startverdeling in autoPlan */
const costOf=s=>!s.stops.length?0:COST_MODE==='travel'?s.trav+(+D.settings.kmWeight||0)*s.km:s.trav+waitBetween(s)+W_OVER*s.over+(s.pauseMissing?W_PAUSE:0)+(+D.settings.kmWeight||0)*s.km;
/* Harde overtredingen: te laat, overwerk, ontbrekende vaardigheid, gemiste vaste pauze */
const violOf=s=>s.late+s.over+s.skillBad.length*1000+(s.vastMissed?1000:0);
const feas=s=>violOf(s)<.5;
const penal=s=>costOf(s)+violOf(s)*8;

/* ---------- optimalisatie ---------- */
/* Vroegste toegestane starttijd vandaag (minuten sinds middernacht): nu, plus een minimale
   voorbereidingstijd (D.settings.voorbereidingMin, standaard 0 min — reistijd wordt al los
   meegerekend door bestPos()/simulate() zelf), naar boven afgerond op een kwartier. Gedeelde basis
   voor minNewStart() (nieuwe/gewijzigde afspraken) en autoPlan() (automatisch plannen/herberekenen). */
function nowFloor(){
  const lead=D.settings.voorbereidingMin!=null&&D.settings.voorbereidingMin!==''?+D.settings.voorbereidingMin:0;
  const now=new Date();
  return Math.ceil((now.getHours()*60+now.getMinutes()+lead)/15)*15;
}
/* Vroegste toegestane starttijd (minuten sinds middernacht) om een opdracht VANDAAG (opnieuw) te
   plaatsen, zie nowFloor() hierboven. Voor een andere dag dan vandaag: null (geen beperking).
   Gebruikt door de concrete "nieuwe of gewijzigde afspraak"-plekken (placeNewJob(),
   proposeFor()/Slim voorstel, het rechtsklikmenu) — bewust NIET standaard in bestPos() zelf: bestPos()
   wordt ook door de interne optimizer gebruikt om bestaande afspraken hypothetisch te verplaatsen
   tussen medewerkers (ruilen/verbeteren); die aanroepen gaan altijd over afspraken die al een geldige
   plek hadden en worden alleen overgenomen als het resultaat beter is, dus daar hoort deze grens niet
   thuis (en bestPos(...,false) mag daar nooit null teruggeven, dat verwachten die aanroepers niet).
   autoPlan() past voor vandaag zijn EIGEN, bredere versie van deze grens toe (zie daar: nowFloor() +
   "frozen" al-begonnen opdrachten), zodat ook automatisch plannen/herberekenen zich eraan houdt. */
function minNewStart(ids){
  if(!ids||!ids.length)return null;
  const j0=JOB[ids[0]];if(!j0||j0.date!==todayIso())return null;
  return nowFloor();
}
/* minT: optioneel, alleen door de concrete nieuwe/gewijzigde-afspraak-plekken hierboven meegegeven
   (minNewStart(ids)). Weglaten (zoals alle interne optimizer-aanroepen doen) betekent: geen grens,
   exact het oorspronkelijke gedrag van bestPos(). */
function bestPos(w,route,ids,strict,minT){
  let best=null;
  for(let p=0;p<=route.length;p++){
    const arr=route.slice(0,p).concat(ids,route.slice(p));const s=simulate(w,arr);
    if(strict&&!feas(s))continue;
    if(minT!=null&&ids.some(id=>{const g=s.seg.find(x=>x.k==='job'&&x.id===id);return g&&g.a<minT}))continue;
    const c=strict?costOf(s):penal(s);
    if(!best||c<best.c)best={c,p,arr,s};
  }
  return best;
}
/* Bezoek = klant + locatie + dag (en per tijdsspanne van VISIT_GAP minuten één bezoekmoment). Het bezoek is de planningseenheid: het wordt als geheel aan één medewerker toegewezen. */
/* Alle auto's van de bezoeken waartoe de gegeven afspraken behoren (voor handmatig verplaatsen) */
function expandVisits(ids){visitReset();const out=[],seen=new Set();for(const id of ids){if(!JOB[id]){if(!seen.has(id)){seen.add(id);out.push(id)}continue}for(const x of visitIds(id))if(!seen.has(x)){seen.add(x);out.push(x)}}return out}
const VISIT_GAP=180;
let VC={};
let VSEQ=0;
const newVisitId=date=>'v'+date.replace(/-/g,'')+'-'+Date.now().toString(36)+'-'+(VSEQ++).toString(36)+Math.random().toString(36).slice(2,6);
/* Bezoek-ID wordt bij de afspraak opgeslagen (j.visit) en hergebruikt zolang de afspraken bij elkaar blijven, zodat tijdswijzigingen het bezoek niet van ID veranderen. Uniek per dag. */
function visitMapDay(date){
  const groups={};
  jobsOn(date).forEach(j=>{const l=LOC[j.locationId]||{};const base=(l.customerId||'')+'|'+j.locationId;
    (groups[base]=groups[base]||[]).push(j)});
  const m={},used=new Set(),pre='v'+date.replace(/-/g,'');
  Object.values(groups).forEach(g=>{
    g.sort((a,b)=>((t2m(a.from)??0)-(t2m(b.from)??0))||(a.id>b.id?1:-1));
    const clusters=[];let cur=null,last=null;
    g.forEach(j=>{const f=t2m(j.from);if(!cur||(last!=null&&f!=null&&f-last>VISIT_GAP)){cur=[];clusters.push(cur)}cur.push(j);if(f!=null)last=f});
    clusters.forEach(c=>{
      let id=null;for(const j of c){if(j.visit&&j.visit.startsWith(pre)&&!used.has(j.visit)){id=j.visit;break}}
      if(!id)id=newVisitId(date);
      used.add(id);c.forEach(j=>{j.visit=id;m[j.id]=id});
    });
  });
  return m;
}
function visitOf(id){const j=JOB[id];if(!j)return 'J'+id;if(!VC[j.date])VC[j.date]=visitMapDay(j.date);return VC[j.date][id]||'J'+id}
function visitReset(){VC={}}
function visitIds(id){const j=JOB[id];if(!j)return [id];const v=visitOf(id);return jobsOn(j.date).filter(x=>visitOf(x.id)===v).sort((a,b)=>((t2m(a.from)??0)-(t2m(b.from)??0))).map(x=>x.id)}
function blocksOf(r){const b=[],idx={};for(const id of r){const v=visitOf(id);if(idx[v]===undefined){idx[v]=b.length;b.push({loc:v,ids:[],dur:0})}b[idx[v]].ids.push(id);b[idx[v]].dur+=JOB[id]?jobDur(JOB[id]):0}return b}
/* Ongedeelde eenheden uit een lijst auto's: per bezoek alle auto's die nog in de lijst staan */
function unitsOf(ids){const want=new Set(ids),done=new Set(),out=[];for(const id of ids){if(done.has(id))continue;const u=visitIds(id).filter(x=>want.has(x)&&!done.has(x));if(!u.length)u.push(id);u.forEach(x=>done.add(x));out.push(u)}return out}
/* Zoek medewerkers die op dezelfde fysieke plek al een ander bezoek hebben en controleer of het volledige bezoek u bij hen past */
function samePlaceFit(u,R,ws,minT){
  const l=JOB[u[0]]&&LOC[JOB[u[0]].locationId];if(!l)return{fit:false,reason:'geen locatie'};
  let best=null;const tried=[];
  for(const w of ws){const r=R[w.id]||[];if(!r.some(id=>JOB[id]&&!u.includes(id)&&samePhysicalLocation(LOC[JOB[id].locationId],l)))continue;
    const b=bestPos(w,r,u,true,minT);
    if(b){if(!best||b.c<best.c)best={fit:true,w:w.id,arr:b.arr,c:b.c,s:b.s}}
    else{const nb=bestPos(w,r,u,false,minT);tried.push(w.name+': '+(nb?(nb.s.lateJobs.length?'te laat '+nb.s.lateJobs.map(id=>JOB[id].plate||id).join(', '):nb.s.over>.5?'buiten werktijd':nb.s.skillBad.length?'vaardigheid ontbreekt':'past niet'):'past niet'))}}
  return best||{fit:false,reason:tried.length?tried.join('; '):'geen medewerker op deze plek'};
}
/* Repair-pass voor volledig onbezette bezoeken (na insertLoop), diepte 1:
   1) directe herplaatsing: het hele bezoek bij een medewerker waar het haalbaar past;
   2) anders één al gepland bezoek (niet vastgezet) van een kandidaat-medewerker naar een andere medewerker verplaatsen,
      zodat het onbezette bezoek bij de kandidaat past.
   Beide betrokken routes worden volledig doorgerekend (reistijd, parkeren, pauze, werktijd, tijdvensters, vaste pauze).
   Een wijziging gaat alleen door als alle routes haalbaar blijven en het aantal geplande auto's toeneemt. */
let REPAIR_LOG=[];
function repairPass(R,ws,pins,todoIds,deadline,minT,frozen){
  const late=()=>deadline&&Date.now()>deadline;
  const ok=(w,arr)=>{const s=simulate(w,arr);return feas(s)?s:null};
  frozen=frozen||(()=>false);
  let gained=0;
  for(const U of unitsOf(todoIds)){
    if(late())break;
    if(Object.values(R).some(r=>r.includes(U[0])))continue;
    /* 1. direct */
    let best=null;
    for(const w of ws){if(U.some(id=>!skillOk(w,JOB[id])))continue;const b=bestPos(w,R[w.id]||[],U,true,minT);if(b){const d=b.c-costOf(simulate(w,R[w.id]||[]));if(!best||d<best.d)best={d,ch:{[w.id]:b.arr},how:'direct bij '+w.name}}}
    /* 2. diepte 1: één bezoek B van kandidaat A naar medewerker C */
    if(!best)for(const A of ws){
      if(late())break;
      if(U.some(id=>!skillOk(A,JOB[id])))continue;
      const rA=R[A.id]||[],cA0=costOf(simulate(A,rA));
      for(const B of blocksOf(rA)){
        /* Een al begonnen (bevroren) bezoek wordt nooit als 'donor' gebruikt om ruimte te maken. */
        if(B.ids.some(id=>pins[id]||frozen(id)))continue;
        const remA=rA.filter(id=>!B.ids.includes(id));
        const bA=bestPos(A,remA,U,true,minT);if(!bA)continue;
        for(const C of ws){
          if(C.id===A.id||B.ids.some(id=>!skillOk(C,JOB[id])))continue;
          const rC=R[C.id]||[],bC=bestPos(C,rC,B.ids,true,minT);if(!bC)continue;
          if(!ok(A,bA.arr)||!ok(C,bC.arr))continue;
          const d=(bA.c-cA0)+(bC.c-costOf(simulate(C,rC)));
          if(!best||d<best.d)best={d,ch:{[A.id]:bA.arr,[C.id]:bC.arr},how:`${JOB[B.ids[0]].plate}… van ${A.name} naar ${C.name}, bezoek erbij bij ${A.name}`};
        }
      }
    }
    if(best){
      const before=Object.values(R).reduce((n,r)=>n+r.length,0);
      const trial={...R,...best.ch};const after=Object.values(trial).reduce((n,r)=>n+r.length,0);
      if(after>before&&Object.keys(best.ch).every(wid=>ok(WRK[wid],trial[wid]))){Object.assign(R,best.ch);gained+=U.length;REPAIR_LOG.push((JOB[U[0]].plate||U[0])+': '+best.how)}
    }
  }
  return gained;
}
function insertLoop(rest,R,ws,minT){
  const base={};const upd=wid=>base[wid]=costOf(simulate(WRK[wid],R[wid]));ws.forEach(w=>upd(w.id));
  let units=unitsOf(rest);
  if(!units.length)return;
  /* Kostentabel: voor elk nog te plaatsen bezoek de optie (beste plek + meerkosten) bij elke medewerker, aflopend
     gesorteerd. Bij elke plaatsing verandert maar één medewerkersroute, dus hoeft alleen de rij van díe medewerker
     herberekend te worden voor de resterende bezoeken — niet alles bij alle medewerkers opnieuw (dat maakte deze
     stap bij veel medewerkers en veel bezoeken onevenredig traag: O(bezoeken² × medewerkers) in plaats van
     O(bezoeken² ) hieronder). */
  const calcOpt=(u,w)=>{const b=bestPos(w,R[w.id],u,true,minT);return b?{w:w.id,arr:b.arr,d:b.c-base[w.id]}:null};
  const optsOf=new Map();
  units.forEach(u=>{const opts=[];for(const w of ws){const o=calcOpt(u,w);if(o)opts.push(o)}opts.sort((a,b)=>a.d-b.d);optsOf.set(u,opts)});
  /* Index: welke medewerkers hebben al een bezoek op precies deze fysieke plek (voor stap 1 hieronder), zodat
     samePlaceFit niet elke ronde alle medewerkers hoeft langs te gaan. */
  const locKey=u=>{const l=JOB[u[0]]&&LOC[JOB[u[0]].locationId];return l?physKey(l):''};
  const locWorkers=new Map();
  ws.forEach(w=>{const seen=new Set();(R[w.id]||[]).forEach(id=>{const l=JOB[id]&&LOC[JOB[id].locationId];if(!l)return;const k=physKey(l);if(seen.has(k))return;seen.add(k);
    if(!locWorkers.has(k))locWorkers.set(k,new Set());locWorkers.get(k).add(w.id)})});
  const place=(u,wid,arr)=>{
    R[wid]=arr;upd(wid);
    const k=locKey(u);if(!locWorkers.has(k))locWorkers.set(k,new Set());locWorkers.get(k).add(wid);
    units=units.filter(x=>x!==u);optsOf.delete(u);
    const w=WRK[wid];
    for(const x of units){const opts=optsOf.get(x).filter(o=>o.w!==wid);const o=calcOpt(x,w);if(o)opts.push(o);opts.sort((a,b)=>a.d-b.d);optsOf.set(x,opts)}
  };
  while(units.length){
    /* Stap 1, vóór de normale selectie: staat een medewerker al op dezelfde fysieke plek en past het volledige bezoek bij hem/haar, dan gaat het bezoek naar die medewerker */
    let direct=null;
    for(const u of units){
      const cand=locWorkers.get(locKey(u));if(!cand||!cand.size)continue;
      const r=samePlaceFit(u,R,[...cand].map(id=>WRK[id]).filter(Boolean),minT);
      if(r.fit&&(!direct||r.c<direct.c))direct={u,...r};
    }
    if(direct){place(direct.u,direct.w,direct.arr);continue}
    let pick=null;
    for(const u of units){
      const opts=optsOf.get(u);if(!opts||!opts.length)continue;
      const pr=Math.max(...u.map(id=>+(JOB[id]&&JOB[id].priority)||2));
      /* Het hele bezoek moet binnen één medewerker passen; anders blijft het bezoek liever even onbezet */
      const regret=opts.length>1?opts[1].d-opts[0].d:300;
      const score=pr*1e6+Math.min(regret,999)*100-opts[0].d;
      if(!pick||score>pick.score)pick={u,score,o:opts[0]};
    }
    if(!pick)break;
    place(pick.u,pick.o.w,pick.o.arr);
  }
}
function better(vN,cN,vO,cO){return vN<vO-.5||(vN<=vO+.01&&cN<cO-.5)}
/* Lokale verbetering. Binnen een route: volgorde van bezoeken. Tussen medewerkers (within=false): hele bezoeken verplaatsen of ruilen,
   met stabiliteitsbescherming: nooit vastgezette bezoeken; harde KPI's (te laat, overwerk, vaardigheid, niet-geplande pauzes) mogen niet
   verslechteren; de ruil moet minstens 10 min niet-productieve tijd of 5% van de totale routescore opleveren; 10 punten per bezoek dat
   van zijn oorspronkelijke medewerker (orig) wordt weggehaald. */
const IMP_MIN_NP=10,IMP_MIN_PCT=.05,PLAN_BUDGET_MS=500;/* rekentijd per kandidaat voor de ruilstap */
/* minT/frozen: alleen door autoPlan() meegegeven voor vandaag (zie daar) — een al begonnen (bevroren)
   bezoek wordt door improve() helemaal niet aangeraakt (geen enkele zet, ook geen herschikking binnen
   dezelfde medewerker), en geen enkele zet met een NIET-bevroren bezoek mag dat bezoek vóór minT laten
   beginnen. Weggelaten (zoals bij een andere dag dan vandaag): ongewijzigd gedrag. */
function improve(R,ws,pins,within,orig,deadline,minT,frozen){
  orig=orig||{};frozen=frozen||new Set();const late=()=>deadline&&Date.now()>deadline;
  const C={};const ev=wid=>{const s=simulate(WRK[wid],R[wid]);return{c:costOf(s),v:violOf(s),np:npOf(s),pm:s.pauseMissing?1:0}};
  ws.forEach(w=>C[w.id]=ev(w.id));
  const total=()=>ws.reduce((t,w)=>t+C[w.id].c,0);
  const pen=(ids,from,to)=>{const id=ids[0];return orig[id]===from?W_MOVE:orig[id]===to?-W_MOVE:0};
  const mk=(A,arr)=>{const s=simulate(A,arr);return{c:costOf(s),v:violOf(s),np:npOf(s),pm:s.pauseMissing?1:0,s}};
  /* true als één van de (niet-bevroren) ids in deze simulatie vóór minT begint: zo'n kandidaat wordt nooit overgenomen. */
  const badMin=(res,ids)=>minT!=null&&ids.some(id=>{if(frozen.has(id))return false;const g=res.s.seg.find(x=>x.k==='job'&&x.id===id);return g&&g.a<minT});
  const crossOk=(oA,oB,nA,nB,p)=>{
    const vo=oA.v+oB.v,vn=nA.v+nB.v;
    if(vn<vo-.5)return true;
    if(vn>vo+.01||nA.pm+nB.pm>oA.pm+oB.pm)return false;
    const so=oA.c+oB.c,sn=nA.c+nB.c+p;if(sn>=so-.5)return false;
    return (oA.np+oB.np)-(nA.np+nB.np)>=IMP_MIN_NP||(so-sn)>=IMP_MIN_PCT*total();
  };
  /* Samengestelde zet: 1-2 bezoeken van A ruilen tegen 0-2 bezoeken van B (dekt 'twee samen verplaatsen' en 'één tegen twee ruilen').
     Alleen geprobeerd als de enkelvoudige zetten niets meer opleveren. */
  const ins=(W,r,blks)=>{let a=r;for(const b of blks){const x=bestPos(W,a,b.ids,false,minT);if(!x)return null;a=x.arr}return a};
  const subsets=(arr,min,max)=>{const out=[];if(min<=0)out.push([]);for(let i=0;i<arr.length;i++){if(max>=1&&min<=1)out.push([arr[i]]);if(max>=2)for(let k=i+1;k<arr.length;k++)out.push([arr[i],arr[k]])}return out};
  const compound=()=>{
    for(const A of ws)for(const B of ws){if(A.id===B.id)continue;if(late())return false;
      const ba=blocksOf(R[A.id]).filter(b=>!b.ids.some(id=>pins[id]||frozen.has(id)||!skillOk(B,JOB[id])));
      const bb=blocksOf(R[B.id]).filter(b=>!b.ids.some(id=>pins[id]||frozen.has(id)||!skillOk(A,JOB[id])));
      for(const SA of subsets(ba,1,2))for(const SB of subsets(bb,0,2)){
        if(SA.length===1&&SB.length<=1)continue;if(SB.length>SA.length)continue;
        const outA=new Set(SA.flatMap(b=>b.ids)),outB=new Set(SB.flatMap(b=>b.ids));
        const nAarr=ins(A,R[A.id].filter(id=>!outA.has(id)),SB);if(!nAarr)continue;
        const nBarr=ins(B,R[B.id].filter(id=>!outB.has(id)),SA);if(!nBarr)continue;
        const eA=mk(A,nAarr),eB=mk(B,nBarr);
        const p=SA.reduce((t,b)=>t+pen(b.ids,A.id,B.id),0)+SB.reduce((t,b)=>t+pen(b.ids,B.id,A.id),0);
        if(crossOk(C[A.id],C[B.id],eA,eB,p)){R[A.id]=nAarr;R[B.id]=nBarr;C[A.id]=eA;C[B.id]=eB;return true}
      }}
    return false;
  };
  let it=0,changed=true;
  while(changed&&it<80&&!late()){changed=false;it++;
    outer:for(const A of ws){
      const ra=R[A.id],blocks=blocksOf(ra);
      for(const blk of blocks){
        if(blk.ids.some(id=>frozen.has(id)))continue; /* al begonnen: geen enkele zet voor dit bezoek */
        const rem=ra.filter(id=>!blk.ids.includes(id));
        const pinned=blk.ids.some(id=>pins[id]);
        const targets=(within||pinned)?[A]:ws;
        let nRem=null;
        for(const B of targets){
          if(B.id!==A.id&&blk.ids.some(id=>!skillOk(B,JOB[id])))continue;
          const rb=B.id===A.id?rem:R[B.id];
          for(let p=0;p<=rb.length;p++){
            const arr=rb.slice(0,p).concat(blk.ids,rb.slice(p));
            if(B.id===A.id){const n=mk(A,arr);if(better(n.v,n.c,C[A.id].v,C[A.id].c)&&!badMin(n,blk.ids)){R[A.id]=arr;C[A.id]=n;changed=true;break outer}continue}
            if(!nRem)nRem=mk(A,rem);
            const nB=mk(B,arr);
            if(crossOk(C[A.id],C[B.id],nRem,nB,pen(blk.ids,A.id,B.id))&&!badMin(nB,blk.ids)){R[A.id]=rem;R[B.id]=arr;C[A.id]=nRem;C[B.id]=nB;changed=true;break outer}
          }
        }
      }
      if(!within)for(const B of ws){if(B.id<=A.id)continue;
        for(const a of blocksOf(R[A.id])){if(a.ids.some(id=>pins[id]||frozen.has(id)||!skillOk(B,JOB[id])))continue;
          for(const b of blocksOf(R[B.id])){if(b.ids.some(id=>pins[id]||frozen.has(id)||!skillOk(A,JOB[id])))continue;
            const nA=bestPos(A,R[A.id].filter(id=>!a.ids.includes(id)),b.ids,false,minT),nB=bestPos(B,R[B.id].filter(id=>!b.ids.includes(id)),a.ids,false,minT);
            if(!nA||!nB)continue;
            const eA=mk(A,nA.arr),eB=mk(B,nB.arr);
            if(crossOk(C[A.id],C[B.id],eA,eB,pen(a.ids,A.id,B.id)+pen(b.ids,B.id,A.id))){R[A.id]=nA.arr;R[B.id]=nB.arr;C[A.id]=eA;C[B.id]=eB;changed=true;break outer}
          }
        }
      }
      const bl=blocksOf(R[A.id]);
      for(let i=0;i<bl.length-1;i++)for(let k=i+1;k<bl.length;k++){
        if(bl.slice(i,k+1).some(b=>b.ids.some(id=>frozen.has(id))))continue; /* bevroren bezoek: volgorde niet aanraken */
        const nb=bl.slice(0,i).concat(bl.slice(i,k+1).reverse(),bl.slice(k+1));const arr=nb.flatMap(b=>b.ids);
        const n=mk(A,arr);if(better(n.v,n.c,C[A.id].v,C[A.id].c)&&!badMin(n,arr.filter(id=>!frozen.has(id)))){R[A.id]=arr;C[A.id]=n;changed=true;break outer}
      }
    }
    if(!changed&&!within&&compound())changed=true;
  }
}
/* Meer voertuigen kwijt kunnen: haal een stop uit een rit, zet een ongeplande groep erin en plaats de stop elders terug */
function eject(R,ws,pins,jobs){
  for(let round=0;round<8;round++){
    const inR=new Set(Object.values(R).flat()),groups={};
    jobs.filter(j=>!inR.has(j.id)).sort((a,b)=>(+b.priority||2)-(+a.priority||2)).forEach(j=>(groups[j.locationId]=groups[j.locationId]||[]).push(j.id));
    const cand=Object.values(groups).flatMap(g=>g.length>1?[g,...g.map(x=>[x])]:[g]);
    let gain=false;
    tryAll:for(const G of cand){
      for(const A of ws){if(G.some(id=>!skillOk(A,JOB[id])))continue;const b=bestPos(A,R[A.id],G,true);if(b){R[A.id]=b.arr;gain=true;break tryAll}}
      for(const A of ws){if(G.some(id=>!skillOk(A,JOB[id])))continue;
        for(const blk of blocksOf(R[A.id])){if(blk.ids.some(id=>pins[id]===A.id))continue;
          const rem=R[A.id].filter(id=>!blk.ids.includes(id));const bA=bestPos(A,rem,G,true);if(!bA)continue;
          let placed=null;
          for(const B of ws){if(blk.ids.some(id=>!skillOk(B,JOB[id])))continue;const base=B.id===A.id?bA.arr:R[B.id];const bb=bestPos(B,base,blk.ids,true);if(bb&&(!placed||bb.c<placed.c))placed={w:B.id,arr:bb.arr,c:bb.c}}
          if(placed){R[A.id]=bA.arr;R[placed.w]=placed.arr;gain=true;break tryAll}
        }
      }
    }
    if(!gain)break;
  }
}
function getPlan(date){D.plans[date]=D.plans[date]||{routes:{},pinned:{}};const P=D.plans[date];P.routes=P.routes||{};P.pinned=P.pinned||{};return P}
const hasPlan=date=>!!(D.plans[date]&&(D.plans[date].auto||D.plans[date].edited||D.plans[date].archived));
function cleanPlan(date){
  const P=getPlan(date),ok=new Set(jobsOn(date).map(j=>j.id)),seen=new Set();
  for(const wid of Object.keys(P.routes)){if(!WRK[wid]){delete P.routes[wid];continue}P.routes[wid]=P.routes[wid].filter(id=>ok.has(id)&&!seen.has(id)&&seen.add(id))}
  for(const id of Object.keys(P.pinned))if(!ok.has(id)||!WRK[P.pinned[id]])delete P.pinned[id];
  return P;
}
/* Afdwingen: elk bezoek (één Visit-ID) bij precies één medewerker en aaneengesloten in de route. Bestaande routes met een gesplitst bezoek worden hersteld.
   jobs/skipped: dezelfde (door P.skip ontdane) lijst/toets als autoPlan() zelf gebruikt — anders zou een
   bewust overgeslagen opdracht (zie minNewStart()/placeNewJob()) hier alsnog, via de bezoek-samenhang met
   een WEL al geplaatste opdracht bij dezelfde klant/locatie, stiekem in iemands route terecht kunnen komen.
   visitIds() zelf kijkt naar ALLE opdrachten van die dag (kent P.skip niet), dus ook de expansie van een
   bezoek moet expliciet opnieuw gefilterd worden, niet alleen de groep-"zaadjes" hierboven. */
function enforceVisits(date,R,pins,blocked,jobs,skipped,minT,frozen){
  frozen=frozen||new Set();
  const vm=visitMapDay(date);VC[date]=vm;skipped=skipped||(()=>false);
  /* Huidige medewerker per id (vóór eventuele verplaatsing hieronder): een bevroren (al begonnen) lid
     van een bezoek mag nooit verplaatst worden, dus het bezoek moet bij ZIJN medewerker blijven. */
  const where={};Object.keys(R).forEach(wid=>(R[wid]||[]).forEach(id=>where[id]=wid));
  const groups={};(jobs||jobsOn(date)).forEach(j=>(groups[vm[j.id]]=groups[vm[j.id]]||[]).push(j.id));
  for(const v of Object.keys(groups)){
    const ids=visitIds(groups[v][0]).filter(x=>vm[x]===v&&!skipped(x));
    if(!ids.length)continue;
    const holders={};Object.keys(R).forEach(wid=>{const n=ids.filter(x=>R[wid].includes(x)).length;if(n)holders[wid]=n});
    const pinW=[...new Set(ids.map(x=>pins[x]).filter(Boolean))];
    const frozenIds=ids.filter(x=>frozen.has(x)),frozenW=[...new Set(frozenIds.map(x=>where[x]).filter(Boolean))];
    const wids=Object.keys(holders);
    const contig=wids.length===1&&blocksOf(R[wids[0]]).filter(b=>b.loc===v).length===1;
    if(wids.length===1&&holders[wids[0]]===ids.length&&contig&&(!pinW.length||pinW[0]===wids[0])&&(!frozenW.length||frozenW[0]===wids[0]))continue;
    const moveable=ids.filter(x=>!frozen.has(x));
    if(pinW.length>1||frozenW.length>1||(pinW.length&&frozenW.length&&pinW[0]!==frozenW[0])){moveable.forEach(x=>blocked.add(x));continue}
    const target=frozenW[0]||pinW[0]||wids.sort((a,b)=>holders[b]-holders[a])[0];
    if(!target||!WRK[target]){moveable.forEach(x=>blocked.add(x));continue}
    Object.keys(R).forEach(wid=>{R[wid]=R[wid].filter(x=>!moveable.includes(x))});
    if(!moveable.length)continue; /* alleen bevroren leden in dit bezoek: niets te verplaatsen */
    const before=violOf(simulate(WRK[target],R[target]||[])),b=bestPos(WRK[target],R[target]||[],moveable,false,minT);
    if(b&&violOf(b.s)<=before+.5)R[target]=b.arr;
    else{const keep=moveable.filter(x=>pins[x]===target);if(keep.length){const bp=bestPos(WRK[target],R[target]||[],keep,false,minT);if(bp)R[target]=bp.arr}moveable.filter(x=>!keep.includes(x)).forEach(x=>blocked.add(x))}
  }
}
/* Invariant: één logisch bezoek = één Visit-ID = één medewerker */
function visitInvariant(date){
  const P=D.plans[date]||{routes:{}};const out=[];const where={};
  Object.entries(P.routes||{}).forEach(([wid,r])=>r.forEach(id=>where[id]=wid));
  const vm=visitMapDay(date);VC[date]=vm;const byV={};jobsOn(date).forEach(j=>(byV[vm[j.id]]=byV[vm[j.id]]||[]).push(j.id));
  for(const [v,ids] of Object.entries(byV)){const ws=[...new Set(ids.map(x=>where[x]).filter(Boolean))];if(ws.length>1)out.push(v+': over '+ws.length+' medewerkers')}
  return out;
}
/* Diagnose per afspraak: kenteken | klant | tijd | visitId | blockId | medewerker */
function visitDiag(date){
  const P=D.plans[date]||{routes:{}};const where={};Object.entries(P.routes||{}).forEach(([wid,r])=>r.forEach(id=>where[id]=wid));
  const vm=visitMapDay(date);VC[date]=vm;
  return jobsOn(date).slice().sort((a,b)=>((t2m(a.from)??0)-(t2m(b.from)??0))).map(j=>{const l=LOC[j.locationId]||{},c=CUS[l.customerId]||{},w=where[j.id];return{kenteken:j.plate||j.id,klant:c.name||l.customerId||'',locatie:l.name||j.locationId,tijd:j.from||'',visitId:vm[j.id],blockId:w?vm[j.id]+'@'+w:'(niet gepland)',medewerker:w?(WRK[w]||{}).name:'-'}});
}
function autoPlan(date){
  visitReset();REPAIR_LOG=[];let blocked=new Set();
  const P=cleanPlan(date),pins=P.pinned,skip=P.skip||{},jobs=jobsOn(date).filter(j=>!(skip[j.id]&&!pins[j.id]));
  /* Medewerkers met handmatige aanpassingen (vastgezette bezoeken of P.editW) houden hun route; alleen de overigen worden opnieuw ingepland */
  /* Vastzetting door de import (P.pinAuto) houdt alleen dat bezoek vast; een handmatige vastzetting houdt de hele route van die medewerker vast */
  const pa=P.pinAuto||{},autoPin=id=>pins[id]&&pa[id]===pins[id];
  const manW=new Set([...Object.keys(pins).filter(id=>!autoPin(id)).map(id=>pins[id]),...Object.keys(P.editW||{})]);
  const ws=D.workers.filter(w=>avail(w,date)&&!manW.has(w.id));
  const R={};D.workers.forEach(w=>{if(manW.has(w.id))R[w.id]=(P.routes[w.id]||[]).slice()});
  const bij=new Set(jobs.map(j=>j.id));ws.forEach(w=>R[w.id]=(P.routes[w.id]||[]).filter(id=>bij.has(id)&&(!pins[id]||pins[id]===w.id)));
  /* Vandaag (ook bij de ALLEREERSTE planning van de dag — zie hieronder waarom die geen uitzondering
     krijgt): afspraken die al begonnen zijn (hun huidige, gesimuleerde starttijd ligt vóór nu) blijven
     exact op hun plek staan — zie improve()/insertLoop()/repairPass()/enforceVisits() hieronder. Alles
     wat nog moet plaatsvinden mag wel geoptimaliseerd worden, maar nooit naar een tijdstip vóór nu (+
     voorbereidingstijd, nowFloor()). Geen uitzondering voor een dag die nog nooit gepland is: staat
     het bijvoorbeeld al 14:30 en klikt de planner voor het eerst op "Automatisch plannen" voor vandaag,
     dan mag er nooit alsnog een afspraak om 09:00 verschijnen — die tijd is al voorbij, wat er ook nog
     niet gepland was. Past een ochtendafspraak nergens meer, dan blijft hij gewoon "Niet ingepland" (zie
     whyUnplanned()), precies zoals bij elke andere herberekening. Op een andere dag dan vandaag (of een
     dag zonder enige datumgebonden grens) blijft dit ongewijzigd: minT is dan null, geen beperking. */
  const minT=date===todayIso()?nowFloor():null;
  const frozen=new Set();
  if(minT!=null)ws.forEach(w=>{const r=R[w.id]||[];if(!r.length)return;const s=simulate(w,r,date);
    r.forEach(id=>{const g=s.seg.find(x=>x.k==='job'&&x.id===id);if(g&&g.a<minT)frozen.add(id)})});
  /* Automatisch vastgezette afspraken die nog niet in de route van hun medewerker staan, daar alsnog plaatsen */
  Object.keys(pins).forEach(id=>{const wid=pins[id];if(!autoPin(id)||!R[wid]||!WRK[wid]||!bij.has(id)||R[wid].includes(id))return;const b=bestPos(WRK[wid],R[wid],[id],false);if(b)R[wid]=b.arr});
  const inR=()=>new Set(Object.values(R).flat());
  /* Oorspronkelijke medewerker per afspraak (vorige planning), voor de stabiliteitspenalty */
  const orig={};Object.entries(P.routes||{}).forEach(([wid,r])=>r.forEach(id=>orig[id]=wid));
  /* Een bezoek met een vastgezette auto blijft bij die medewerker: de overige auto's van dat bezoek gaan erbij */
  /* Uitzondering: past het volledige bezoek niet zonder nieuwe te late auto's bij A, dan blijft het bezoek onbezet met een melding. Nooit stilletjes splitsen. */
  Object.entries(pins).forEach(([id,wid])=>{if(!R[wid]||!WRK[wid]||!JOB[id])return;const miss=visitIds(id).filter(x=>bij.has(x)&&!inR().has(x)&&!pins[x]);if(!miss.length)return;
    const before=violOf(simulate(WRK[wid],R[wid])),b=bestPos(WRK[wid],R[wid],miss,false);
    if(b&&violOf(b.s)<=before+.5)R[wid]=b.arr;else miss.forEach(x=>blocked.add(x))});
  const todo=()=>jobs.map(j=>j.id).filter(id=>!inR().has(id)&&!blocked.has(id));
  /* Drie kandidaat-verdelingen; elk krijgt de ruilstap. Gekozen wordt de beste op harde KPI's en daarna op kosten + stabiliteitspenalty.
     Een kandidaat die afwijkt van 'bestaand verbeteren' moet dezelfde drempel halen als een ruil (≥10 min niet-productieve tijd of ≥5% kosten). */
  const clone=X=>{const o={};Object.keys(X).forEach(k=>o[k]=X[k].slice());return o};
  const base=clone(R),fresh=clone(R);ws.forEach(w=>fresh[w.id]=(R[w.id]||[]).filter(id=>pins[id]===w.id||frozen.has(id)));
  const todoOf=X=>{const s=new Set(Object.values(X).flat());return jobs.map(j=>j.id).filter(id=>!s.has(id)&&!blocked.has(id))};
  const kpi=X=>{const k={cars:0,pm:0,v:0,c:0,np:0,trav:0,km:0,moved:0};ws.forEach(w=>{const r=X[w.id]||[];const s=simulate(w,r,date);k.cars+=r.length;k.pm+=s.pauseMissing?1:0;k.v+=violOf(s);k.c+=costOf(s);k.np+=npOf(s);k.trav+=s.trav;k.km+=s.km;r.forEach(id=>{if(orig[id]&&orig[id]!==w.id&&visitIds(id)[0]===id)k.moved++})});k.score=k.c+W_MOVE*k.moved;return k};
  const isFrozen=id=>frozen.has(id);
  const attempt=(start,mode)=>{const l0=REPAIR_LOG.length;const X=clone(start);COST_MODE=mode;try{insertLoop(todoOf(X),X,ws,minT)}finally{COST_MODE='full'}
    const rep0=todoOf(X);if(rep0.length)repairPass(X,ws,pins,rep0,Date.now()+PLAN_BUDGET_MS,minT,isFrozen);
    const before=clone(X);const dl=Date.now()+PLAN_BUDGET_MS;improve(X,ws,pins,false,orig,dl,minT,frozen);const left=todoOf(X);if(left.length){insertLoop(left,X,ws,minT);const rep1=todoOf(X);if(rep1.length)repairPass(X,ws,pins,rep1,Date.now()+PLAN_BUDGET_MS,minT,isFrozen);improve(X,ws,pins,false,orig,dl+PLAN_BUDGET_MS/2,minT,frozen)}return{X,before,rep:REPAIR_LOG.slice(l0)}};
  const cands=[attempt(base,'full'),attempt(fresh,'travel'),attempt(fresh,'full')].map(a=>({...a,k:kpi(a.X)}));
  const hardBetter=(a,b)=>a.cars!==b.cars?a.cars>b.cars:a.pm!==b.pm?a.pm<b.pm:a.v<b.v-.5?true:a.v>b.v+.5?false:null;
  let pick=cands[0];
  for(const c of cands.slice(1)){const h=hardBetter(c.k,pick.k);
    if(h===true||(h===null&&c.k.score<pick.k.score-.5&&(pick.k.np-c.k.np>=IMP_MIN_NP||pick.k.score-c.k.score>=IMP_MIN_PCT*pick.k.score)))pick=c}
  ws.forEach(w=>R[w.id]=pick.X[w.id]||[]);
  /* Auto's binnen één bezoek in tijdvolgorde, als dat niet slechter is */
  ws.forEach(w=>{const r=R[w.id]||[];if(r.length<2)return;const srt=blocksOf(r).flatMap(b=>b.ids.some(id=>frozen.has(id))?b.ids:b.ids.slice().sort((a,c)=>((t2m(JOB[a].from)??0)-(t2m(JOB[c].from)??0))||(a>c?1:-1)));
    if(srt.join()===r.join())return;const s0=simulate(w,r,date),s1=simulate(w,srt,date);if(violOf(s1)<=violOf(s0)+.01&&costOf(s1)<=costOf(s0)+.01)R[w.id]=srt});
  /* Toelichting voor de planner: verschil met de vorige planning (of, zonder vorige planning, met de eerste plaatsing) */
  {const ref=Object.keys(orig).length?(()=>{const o={};ws.forEach(w=>o[w.id]=(P.routes[w.id]||[]).filter(id=>bij.has(id)));return o})():pick.before;
   const m0={};ws.forEach(w=>(ref[w.id]||[]).forEach(id=>m0[id]=w.id));const mv=new Set();ws.forEach(w=>(R[w.id]||[]).forEach(id=>{if(m0[id]&&m0[id]!==w.id)mv.add(visitOf(id))}));
   const k0=kpi(ref),k1=pick.k;
   P.lastImprove={moved:mv.size,trav:Math.round(k0.trav-k1.trav),km:Math.round(k0.km-k1.km),np:Math.round(k0.np-k1.np),repaired:(pick.rep||[]).filter(x=>Object.values(R).flat().some(id=>JOB[id]&&x.startsWith((JOB[id].plate||id)+':'))),at:Date.now()};}
  enforceVisits(date,R,pins,blocked,jobs,id=>skip[id]&&!pins[id],minT,frozen);
  P.routes=R;P.auto=Date.now();P.edited=manW.size?Date.now():0;
  const bad=visitInvariant(date);if(bad.length)console.warn('Visit-invariant geschonden',bad);
  if(typeof window!=='undefined'&&window.VISITDIAG)console.table(visitDiag(date));
  visitReset();
  return P;
}
function whyUnplanned(j,date){
  /* Bewust niet geplaatst door placeNewJob() ("beste plek in de rit"): er was nergens meer een plek
     op of na de minimale starttijd van vandaag, en er is bewust niet teruggevallen op een plek
     ervóór. Duidelijk anders dan de generieke capaciteitsmelding hieronder. */
  const Pd=D.plans[date];
  if(Pd&&Pd.skip&&Pd.skip[j.id]&&!Pd.pinned[j.id]){const minT=minNewStart([j.id]);if(minT!=null)return`Geen plek meer beschikbaar op of na ${m2t(minT)} vandaag. Kies handmatig een tijdstip, of plan de afspraak voor een andere dag`}
  const ws=D.workers.filter(w=>avail(w,date));
  if(!ws.length)return'Geen medewerker beschikbaar op deze dag';
  const sk=jobSkill(j);const cap=ws.filter(w=>skillOk(w,j));
  if(!cap.length)return`Geen beschikbare medewerker met vaardigheid "${sk}"`;
  const vis=visitIds(j.id),PP=D.plans[date]&&D.plans[date].pinned||{};
  const pw=vis.map(x=>PP[x]).find(x=>x&&WRK[x]);
  if(pw&&vis.length>1&&!feas(simulate(WRK[pw],vis.filter(x=>JOB[x]))))return`⚠ Bezoek kan door de vastzetting niet volledig bij ${WRK[pw].name.split(' ')[0]} worden gepland`;
  if(vis.length>1&&!cap.some(w=>feas(simulate(w,vis)))&&cap.some(w=>feas(simulate(w,[j.id]))))return`Bezoek kan niet volledig door één medewerker worden uitgevoerd (${vis.length} ${T.objMv}): geen medewerker past het hele bezoek binnen werktijd en tijdvenster`;
  if(!cap.some(w=>feas(simulate(w,[j.id])))){
    let b=null;for(const w of cap){const s=simulate(w,[j.id]);if(!b||violOf(s)<b.v)b={w,s,v:violOf(s)}}
    const p=b.s.stops[0];
    if(p&&j.to&&b.s.late>.5)return`Niemand is op tijd: snelste is ${b.w.name.split(' ')[0]} (start ${b.w.start}, aankomst ${m2t(p.arrive)}, klaar ${m2t(p.end)}), maar venster eindigt om ${j.to}. Ruimer venster of medewerker dichterbij nodig`;
    if(b.s.over>.5)return`Past niet binnen werktijd: zelfs ${b.w.name.split(' ')[0]} is pas om ${m2t(b.s.finish)} terug (eindtijd ${b.w.end})`;
    return'Past niet binnen werktijd en tijdvenster, ook niet als enige opdracht';
  }
  return'Onvoldoende capaciteit binnen werktijden en tijdvensters';
}

/* ---------- handmatige aanpassingen ---------- */
function moveJobs(ids,wid,before){
  ids=expandVisits(ids);if(before&&ids.includes(before))before=null;
  const P=getPlan(S.date);
  if(P.prefs)ids.forEach(id=>delete P.prefs[id]);
  for(const k of Object.keys(P.routes))P.routes[k]=P.routes[k].filter(id=>!ids.includes(id));
  if(!wid){ids.forEach(id=>delete P.pinned[id])}
  else{
    const r=P.routes[wid]=P.routes[wid]||[];
    if(before==='best'){const b=bestPos(WRK[wid],r,ids,true)||bestPos(WRK[wid],r,ids,false);P.routes[wid]=b.arr}
    else if(before){const i=r.indexOf(before);r.splice(i<0?r.length:i,0,...ids)}
    else r.push(...ids);
    ids.forEach(id=>P.pinned[id]=wid);
  }
  P.edited=Date.now();save();render();
  toast(wid?`Verplaatst naar ${WRK[wid].name} en vastgezet. Tijden en route zijn herberekend.`:'Uit de planning gehaald.');
  if(wid){
    const s=simulate(WRK[wid],P.routes[wid]||[]),late=s.lateJobs||[];
    if(late.length){
      const parts=late.slice(0,3).map(id=>{const j=JOB[id]||{},seg=s.seg.find(x=>x.k==='job'&&x.id===id),tm=seg?m2t(seg.a):'?';
        const win=(j.from||j.to)?` (tijdvak klant ${j.from||'?'}-${j.to||'?'})`:'';return `${j.plate||id} om ${tm}${win}`});
      toast(`Let op: ${WRK[wid].name} komt niet binnen het tijdvak bij ${parts.join('; ')}. De reistijd tussen de klussen is hierbij meegenomen; verplaats of kies een ander moment.`,9000);
    }
  }
}
function timeAt(z,e){const r=z.getBoundingClientRect(),rs=+z.dataset.rs,re=+z.dataset.re;const m=rs+(e.clientX-r.left)/r.width*(re-rs);return Math.max(rs,Math.round(m/5)*5)}
function lateWarn(wid){
  const P=getPlan(S.date);const s=simulate(WRK[wid],P.routes[wid]||[]),late=s.lateJobs||[];if(!late.length)return;
  const parts=late.slice(0,3).map(id=>{const j=JOB[id]||{},seg=s.seg.find(x=>x.k==='job'&&x.id===id),tm=seg?m2t(seg.a):'?';const win=(j.from||j.to)?` (tijdvak klant ${j.from||'?'}-${j.to||'?'})`:'';return `${j.plate||id} om ${tm}${win}`});
  toast(`Let op: ${WRK[wid].name} komt niet binnen het tijdvak bij ${parts.join('; ')}. De reistijd tussen de klussen is hierbij meegenomen; verplaats of kies een ander moment.`,9000);
}
function moveJobsAt(ids,wid,minutes){
  ids=expandVisits(ids);
  const P=getPlan(S.date);
  for(const k of Object.keys(P.routes))P.routes[k]=P.routes[k].filter(id=>!ids.includes(id));
  const r=P.routes[wid]=P.routes[wid]||[];
  const st=simulate(WRK[wid],r);
  let idx=r.length;for(let i=0;i<r.length;i++){const g=st.seg.find(x=>x.k==='job'&&x.id===r[i]);if(g&&g.a>minutes){idx=i;break}}
  r.splice(idx,0,...ids);
  P.prefs=P.prefs||{};ids.forEach((id,k)=>{if(k===0)P.prefs[id]=minutes;else delete P.prefs[id];P.pinned[id]=wid});
  P.edited=Date.now();save();render();
  toast(`Gezet op ${m2t(minutes)} bij ${WRK[wid].name}. Tijden en route zijn herberekend.`);
  lateWarn(wid);
}
function bestWorkerFor(ids){
  const date=S.date,P=getPlan(date),ws=D.workers.filter(w=>avail(w,date));let best=null;
  for(const w of ws){const r=P.routes[w.id]||[],b0=simulate(w,r);const b=bestPos(w,r,ids,true);if(b){const d=b.c-costOf(b0);if(!best||d<best.d)best={w:w.id,d}}}
  return best&&best.w;
}

