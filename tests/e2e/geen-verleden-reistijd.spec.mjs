// Vervolgvragen van de gebruiker op de "geen afspraken in het verleden"-fix:
// 1) Wordt bij de vroegst mogelijke starttijd ook de reistijd meegerekend vanaf de vorige afspraak?
// 2) "Beste plek in de rit" mag bij geen geschikte plek NIET terugvallen op een tijdstip in het
//    verleden: de afspraak moet dan onbepland blijven met een duidelijke melding.
import { test, expect } from "@playwright/test";
import { seedState, resetServer, openApp, addDaysStr } from "./support.mjs";

// Deze eerste test zet GEEN page.clock (in tegenstelling tot de andere twee in dit bestand): hij
// leunt op de aanname dat "nu" ver van DAG afligt, zodat minNewStart() null teruggeeft (zie de
// toelichting hieronder bij minT). Daarom moet DAG hier altijd ver van de echte datum van vandaag
// afstaan, niet een vaste kalenderdatum die op een gegeven moment zelf "vandaag" wordt.
const DAG = addDaysStr(60);

test("De vroegst toegestane starttijd houdt rekening met de reistijd vanaf de vorige afspraak", async ({ page }) => {
  const state = seedState("technische-dienst", DAG);
  await resetServer(page.request, state);
  await openApp(page, DAG);

  const info = await page.evaluate((DAG) => {
    const w = WRK["R"]; // Robin
    // Ankerafspraak dicht bij de standplaats (0 min reizen), met een exacte starttijd: zo is het
    // eindtijdstip van de rit tot dan toe volledig voorspelbaar, los van autoPlan()'s eigen keuzes.
    const anchorLoc = { id: uid("l"), customerId: D.customers[0].id, name: "Anker", address: "", postcode: "", city: "", lat: w.lat, lng: w.lng };
    D.locations.push(anchorLoc);
    const anchor = { id: uid("j"), plate: "ANCHOR", vehicle: "", locationId: anchorLoc.id, date: DAG, type: "reparatie", from: "08:00", to: "", duration: "", priority: 2, notes: "" };
    D.jobs.push(anchor); index();
    const anchorEnd = t2m(anchor.from) + jobDur(anchor); // reparatie = 60 min, dus 09:00

    // Verre klus (Fam. Al-Amin, Houten): duidelijke reistijd vanaf het anker.
    const farLoc = D.locations.find((l) => D.customers.find((c) => c.id === l.customerId && c.name === "Fam. Al-Amin"));
    const travel = leg(lPt(anchorLoc), lPt(farLoc));
    const nj = { id: uid("j"), plate: "WO-20599", vehicle: "", locationId: farLoc.id, date: DAG, type: "storing", from: "", to: "", duration: "", priority: 2, notes: "" };
    D.jobs.push(nj); index();

    const P = getPlan(DAG); P.routes[w.id] = [anchor.id]; P.auto = Date.now();
    const minT = minNewStart([nj.id]); // "nu" ligt op dit punt ver in de toekomst/verleden van de fixture-datum, dus null
    const expectedNaturalStart = anchorEnd + travel.min + (+D.settings.parkMin || 0);
    const b = bestPos(w, [anchor.id], [nj.id], false, minT);
    const seg = b && b.s.seg.find((x) => x.k === "job" && x.id === nj.id);
    return { minT, travelMin: travel.min, anchorEnd, expectedNaturalStart, placedAt: seg ? seg.a : null };
  }, DAG);

  expect(info.travelMin).toBeGreaterThan(5); // sanity: er zit echt reistijd tussen (anders test dit niets)
  expect(info.placedAt).toBe(info.expectedNaturalStart); // ankereinde + reistijd + parkeren, exact
  expect(info.placedAt).toBeGreaterThan(info.anchorEnd + info.travelMin - 1); // dus duidelijk later dan het kale ankereinde
});

test("De reistijd kan de vroegst toegestane starttijd verder naar achteren duwen dan de kale 'nu + voorbereidingstijd'", async ({ page }) => {
  const state = seedState("technische-dienst", DAG);
  await resetServer(page.request, state);
  // Ruim vóór het (nog te plaatsen) ankereinde van 09:00: minT ligt hiermee duidelijk vóór het
  // natuurlijke, reistijd-bepaalde tijdstip — de reistijd is dus de bindende factor, niet minT.
  await page.clock.setFixedTime(new Date(`${DAG}T08:40:00+01:00`));
  await openApp(page, DAG);

  const info = await page.evaluate((DAG) => {
    const w = WRK["R"];
    const anchorLoc = { id: uid("l"), customerId: D.customers[0].id, name: "Anker", address: "", postcode: "", city: "", lat: w.lat, lng: w.lng };
    D.locations.push(anchorLoc);
    const anchor = { id: uid("j"), plate: "ANCHOR2", vehicle: "", locationId: anchorLoc.id, date: DAG, type: "reparatie", from: "08:00", to: "", duration: "", priority: 2, notes: "" };
    D.jobs.push(anchor); index();
    const anchorEnd = t2m(anchor.from) + jobDur(anchor); // 09:00 = 540 min

    const farLoc = D.locations.find((l) => D.customers.find((c) => c.id === l.customerId && c.name === "Fam. Al-Amin"));
    const travel = leg(lPt(anchorLoc), lPt(farLoc));
    const nj = { id: uid("j"), plate: "WO-20699", vehicle: "", locationId: farLoc.id, date: DAG, type: "storing", from: "", to: "", duration: "", priority: 2, notes: "" };
    D.jobs.push(nj); index();
    const P = getPlan(DAG); P.routes[w.id] = [anchor.id]; P.auto = Date.now();

    const expectedNaturalStart = anchorEnd + travel.min + (+D.settings.parkMin || 0); // 09:00 + reistijd
    const minT = minNewStart([nj.id]);
    const b = bestPos(w, [anchor.id], [nj.id], false, minT);
    const seg = b && b.s.seg.find((x) => x.k === "job" && x.id === nj.id);
    return { minT, travelMin: travel.min, expectedNaturalStart, placedAt: seg ? seg.a : null };
  }, DAG);

  expect(info.travelMin).toBeGreaterThan(5); // sanity
  expect(info.minT).toBeLessThan(info.expectedNaturalStart); // minT is hier niet de bindende factor
  expect(info.placedAt).toBe(info.expectedNaturalStart); // de reistijd bepaalt het echte, latere tijdstip
});

test("'Beste plek in de rit' blijft 'Niet ingepland' (met duidelijke melding) als er voor vandaag nergens meer een geschikte plek is, in plaats van terug te vallen op het verleden", async ({ page }) => {
  const state = seedState("technische-dienst", DAG);
  await resetServer(page.request, state);
  // Eerst vroeg op de dag plannen (08:30), zodat er een normale planning voor vandaag staat.
  await page.clock.setFixedTime(new Date(`${DAG}T08:30:00+01:00`));
  await openApp(page, DAG);
  await page.evaluate(() => { delete D.plans[S.date]; autoPlan(S.date); save(); });
  await expect(page.locator(".blk.job").first()).toBeVisible(); // eerste (vrije) planning van de dag staat

  // Vlak voor het einde van de werkdag (16:00): er is geen tijd meer over om een nieuwe afspraak
  // "op de beste plek" te plannen zonder vóór nu uit te komen.
  await page.clock.setFixedTime(new Date(`${DAG}T15:55:00+01:00`));

  const result = await page.evaluate((DAG) => {
    // "Beste plek in de rit", zoals newJobAt()/het rechtsklikmenu dat aanroepen: geen expliciet
    // tijdstip (pre.at = null), de engine zoekt zelf de beste plek.
    const nj = { id: uid("j"), plate: "WO-20799", vehicle: "", locationId: D.locations[0].id, date: DAG, type: D.types[0].id, from: "", to: "", duration: "", priority: 2, notes: "" };
    D.jobs.push(nj); index(); visitReset();
    const wid = D.workers[0].id;
    const before = JSON.stringify(D.plans[nj.date].routes[wid] || []);
    const nm = placeNewJob(nj, { wid, at: null });
    const after = JSON.stringify(D.plans[nj.date].routes[wid] || []);
    save(); render();
    const info = jobPlanInfo(nj);
    return { nm, before, after, st: info.st, reason: whyUnplanned(nj, nj.date) };
  }, DAG);

  expect(result.nm).toBeNull(); // niet geplaatst
  expect(result.after).toBe(result.before); // de bestaande rit van de medewerker is niet aangetast
  expect(result.st).toBe("unplanned"); // de afspraak staat gewoon bij "Niet ingepland"
  expect(result.reason).toMatch(/Geen plek meer beschikbaar/); // met een duidelijke, begrijpelijke reden
  expect(result.reason).not.toMatch(/verleden/); // (geen melding dat hij ooit in het verleden is gezet)

  // En: een volgende "automatisch plannen" via replan() (bijv. door een andere wijziging die dag) mag
  // deze afspraak niet alsnog stiekem in het verleden proppen.
  const afterReplan = await page.evaluate(() => {
    const nj = D.jobs.find((j) => j.plate === "WO-20799");
    replan([nj.date]);
    return jobPlanInfo(nj).st;
  });
  expect(afterReplan).toBe("unplanned");
});
