// Vervolgvraag: laat 'Automatisch plannen' (en elke automatische herberekening, bijv. via replan())
// afspraken die al begonnen zijn exact ongemoeid, en optimaliseert het nog niet begonnen afspraken
// zonder ze ooit vóór nu (+ voorbereidingstijd) te plaatsen?
//
// Aanvullend aandachtspunt van de gebruiker: de allereerste planning van een dag ("freshDay") mocht
// in een eerdere versie van deze fix nog wél een afspraak vóór nu plaatsen (bijv. om 09:00 terwijl het
// al 14:30 is) — dat is een reëel risico voor een planner die voor het eerst op "Automatisch plannen"
// klikt laat op de dag. Fix: er is GEEN uitzondering meer voor de allereerste planning: minT geldt
// voor vandaag altijd, ook als er nog nooit eerder gepland is. Past een afspraak nergens meer (venster
// al voorbij), dan blijft hij gewoon "Niet ingepland", precies zoals bij elke andere herberekening.
import { test, expect } from "@playwright/test";
import { seedState, resetServer, openApp } from "./support.mjs";

const DAG = "2026-12-17";

test("Automatisch (her)plannen laat al begonnen afspraken exact op hun plek staan en plaatst nog niet begonnen afspraken nooit vóór nu", async ({ page }) => {
  const state = seedState("technische-dienst", DAG);
  await resetServer(page.request, state);
  // Eerst vroeg op de dag plannen (08:30: vóór alle tijdvensters van de testset), zodat alle
  // afspraken gewoon hun natuurlijke plek krijgen.
  await page.clock.setFixedTime(new Date(`${DAG}T08:30:00+01:00`));
  await openApp(page, DAG);
  const before = await page.evaluate(() => {
    delete D.plans[S.date];
    autoPlan(S.date);
    const P = D.plans[S.date];
    const snap = (plate) => {
      const j = D.jobs.find((x) => x.plate === plate);
      const wid = Object.keys(P.routes).find((w) => P.routes[w].includes(j.id));
      return { id: j.id, wid, idx: wid ? P.routes[wid].indexOf(j.id) : -1 };
    };
    return { hasPlan: hasPlan(S.date), j101: snap("WO-20101"), j102: snap("WO-20102"), j103: snap("WO-20103") };
  });
  expect(before.hasPlan).toBe(true);
  expect(before.j101.wid).toBeTruthy();
  expect(before.j102.wid).toBeTruthy();
  expect(before.j103.wid).toBeTruthy();

  // Nu is het 10:40: WO-20101 (gepland rond 10:17) en WO-20102 (rond 09:30) zijn al begonnen;
  // WO-20103 (gepland rond 11:00) nog niet.
  await page.clock.setFixedTime(new Date(`${DAG}T10:40:00+01:00`));

  const after = await page.evaluate((before) => {
    const minT = nowFloor();
    autoPlan(S.date); // herberekening: de dag had al een plan (zie hasPlan hierboven)
    const P = D.plans[S.date];
    const snap = (id) => {
      const wid = Object.keys(P.routes).find((w) => P.routes[w].includes(id));
      return { wid, idx: wid ? P.routes[wid].indexOf(id) : -1, start: wid ? simulate(WRK[wid], P.routes[wid], S.date).seg.find((x) => x.k === "job" && x.id === id)?.a ?? null : null };
    };
    return { minT, j101: snap(before.j101.id), j102: snap(before.j102.id), j103: snap(before.j103.id) };
  }, before);

  expect(after.minT).toBe(645); // 10:45 (10:40 naar boven afgerond op een kwartier, 0 min voorbereidingstijd)
  // Al begonnen: exact dezelfde medewerker én exact dezelfde plek in de rit, niet verplaatst.
  expect({ wid: after.j101.wid, idx: after.j101.idx }).toEqual({ wid: before.j101.wid, idx: before.j101.idx });
  expect({ wid: after.j102.wid, idx: after.j102.idx }).toEqual({ wid: before.j102.wid, idx: before.j102.idx });
  // Nog niet begonnen: mag (blijven) staan, maar nooit vóór minT.
  if (after.j103.wid) expect(after.j103.start).toBeGreaterThanOrEqual(after.minT);

  // Een gloednieuwe, nog nergens geplande afspraak van vandaag mag bij deze herberekening ook nooit
  // vóór minT terechtkomen.
  const nieuw = await page.evaluate((DAG) => {
    const nj = { id: uid("j"), plate: "WO-20899", vehicle: "", locationId: D.locations[0].id, date: DAG, type: D.types[1].id, from: "", to: "", duration: "", priority: 2, notes: "" };
    D.jobs.push(nj); index(); visitReset();
    const minT = nowFloor();
    autoPlan(nj.date);
    const P = D.plans[nj.date];
    const wid = Object.keys(P.routes).find((w) => P.routes[w].includes(nj.id));
    if (!wid) return { minT, placed: false };
    const seg = simulate(WRK[wid], P.routes[wid], nj.date).seg.find((x) => x.k === "job" && x.id === nj.id);
    return { minT, placed: true, start: seg ? seg.a : null };
  }, DAG);
  if (nieuw.placed) expect(nieuw.start).toBeGreaterThanOrEqual(nieuw.minT);
});

test("Ook de allereerste planning van een dag plaatst nooit een afspraak vóór nu", async ({ page }) => {
  const state = seedState("technische-dienst", DAG);
  await resetServer(page.request, state);
  // 09:45: de tijdvensters van WO-20101 (09:00-11:00) en WO-20102 (09:30-10:30) zijn inmiddels zo
  // krap dat ze niet meer haalbaar zijn zonder vóór nu te beginnen; WO-20103 (11:00-13:00) kan dat nog
  // wel. Er is op dit moment nog HELEMAAL GEEN planning voor deze dag — dit is dus echt de
  // allereerste keer plannen, mogelijk laat op de ochtend (precies het scenario uit de vraag).
  await page.clock.setFixedTime(new Date(`${DAG}T09:45:00+01:00`));
  await openApp(page, DAG);

  const result = await page.evaluate(() => {
    delete D.plans[S.date]; // garandeer een echte "freshDay": nog geen eerdere planning
    const before = hasPlan(S.date);
    const minT = nowFloor();
    autoPlan(S.date);
    const P = D.plans[S.date];
    const snap = (plate) => {
      const j = D.jobs.find((x) => x.plate === plate);
      const wid = Object.keys(P.routes).find((w) => P.routes[w].includes(j.id));
      if (!wid) return { placed: false, why: whyUnplanned(j, j.date) };
      const seg = simulate(WRK[wid], P.routes[wid], j.date).seg.find((x) => x.k === "job" && x.id === j.id);
      return { placed: true, start: seg ? seg.a : null };
    };
    return { before, minT, j101: snap("WO-20101"), j102: snap("WO-20102"), j103: snap("WO-20103") };
  });

  expect(result.before).toBe(false); // bevestigt: dit was echt de allereerste planning van de dag
  expect(result.minT).toBe(9 * 60 + 45); // 09:45

  // De twee afspraken wiens venster al voorbij is, worden NIET alsnog in het verleden gepland: ze
  // blijven "Niet ingepland" met een begrijpelijke reden — ook al is dit de allereerste planning.
  expect(result.j101.placed).toBe(false);
  expect(result.j101.why).toBeTruthy();
  expect(result.j102.placed).toBe(false);
  expect(result.j102.why).toBeTruthy();

  // De afspraak die nog wél op of na nu past, wordt gewoon geplaatst — en nooit vóór minT.
  expect(result.j103.placed).toBe(true);
  expect(result.j103.start).toBeGreaterThanOrEqual(result.minT);
});
