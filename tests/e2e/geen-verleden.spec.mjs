// Bug: bij het plannen van een nieuwe afspraak voor vandaag bood de planner (rechtsklikmenu, Slim
// voorstel, "beste plek in de rit", automatisch plannen) tijdstippen aan die al voorbij waren (bijv.
// een nieuwe afspraak om 08:45 terwijl het al 12:47 was).
// Fix: minNewStart()/bestPos() in js/02-planning-engine.js weigeren voor een NIEUWE of GEWIJZIGDE
// afspraak van vandaag elke positie die start vóór nu + een minimale voorbereidingstijd
// (D.settings.voorbereidingMin, standaard 0 min — reistijd wordt al los meegerekend, zie
// geen-verleden-reistijd.spec.mjs). Dit geldt centraal voor alle manieren van (her)plaatsen, óók voor
// automatisch plannen/herberekenen zelf (zie geen-verleden-autoplan.spec.mjs): een al begonnen
// afspraak blijft exact staan, en er wordt nooit een afspraak (ook niet bij de allereerste planning
// van een dag) vóór dat tijdstip geplaatst.
import { test, expect } from "@playwright/test";
import { seedState, resetServer, openApp } from "./support.mjs";

const DAG = "2026-12-17"; // datum uit de technische-dienst-testset

test("Nieuwe of verplaatste afspraak van vandaag mag niet vóór nu (+ voorbereidingstijd) worden gepland; bestaande afspraken blijven staan", async ({ page }) => {
  const state = seedState("technische-dienst", DAG);
  await resetServer(page.request, state);
  // Eerst vroeg op de dag plannen (08:30: vóór alle tijdvensters), zodat de 11:00-13:00-afspraak
  // gewoon een plek krijgt — dit scenario gaat over een AL geplaatste afspraak, niet over de
  // allereerste planning zelf (zie geen-verleden-autoplan.spec.mjs voor die laatste).
  await page.clock.setFixedTime(new Date(`${DAG}T08:30:00+01:00`));
  await openApp(page, DAG);
  await page.evaluate(() => { delete D.plans[S.date]; autoPlan(S.date); save(); });

  const before = await page.evaluate(() => {
    const reparatie = D.jobs.find((j) => j.plate === "WO-20103"); // venster 11:00–13:00
    return { hasPlan: hasPlan(S.date), wid: Object.keys(D.plans[reparatie.date].routes).find(w => D.plans[reparatie.date].routes[w].includes(reparatie.id)), id: reparatie.id };
  });
  expect(before.hasPlan).toBe(true);
  expect(before.wid).toBeTruthy(); // de 11:00-afspraak kreeg gewoon een plek bij het eerste keer plannen, vroeg op de dag

  // Nu is het 12:47: de 11:00-afspraak ligt inmiddels in het verleden.
  await page.clock.setFixedTime(new Date(`${DAG}T12:47:00+01:00`));

  const result = await page.evaluate((reparatieId) => {
    const minT = minNewStart([reparatieId]); // 12:47 (+ 0 min standaard voorbereidingstijd), naar boven afgerond op een kwartier = 13:00
    const minTUi = minStartToday(S.date);
    // Opnieuw automatisch plannen nu de dag al eerder gepland is: de bestaande 11:00-afspraak mag
    // niet verdwijnen of zomaar verplaatst worden door deze (nieuwe) grens.
    autoPlan(S.date);
    const reparatie = D.jobs.find((j) => j.id === reparatieId);
    const stillWid = Object.keys(D.plans[reparatie.date].routes).find(w => D.plans[reparatie.date].routes[w].includes(reparatieId));
    // bestPos() zelf: als er voor de meegegeven minT een positie gevonden wordt, start die nooit
    // eerder dan minT (het laaggelegen mechanisme achter placeNewJob()/proposeFor()/applyCand()).
    const wid = stillWid, w = WRK[wid];
    const nj = { id: uid("j"), plate: "WO-20299", vehicle: "", locationId: D.locations[0].id, date: reparatie.date, type: D.types[0].id, from: "", to: "", duration: "", priority: 2, notes: "" };
    D.jobs.push(nj); index(); visitReset();
    const route = D.plans[reparatie.date].routes[wid] || [];
    const b = bestPos(w, route, [nj.id], false, minT);
    const seg = b && b.s.seg.find(x => x.k === "job" && x.id === nj.id);
    // Zonder de grens (minT weggelaten) bestaat er sowieso een positie (bevestigt dat een eventuele
    // null hierboven echt aan de grens ligt, niet aan iets anders mis in het testscenario).
    const withoutLimit = !!bestPos(w, route, [nj.id], false);
    return { minT, minTUi, stillWid, placedAt: seg ? seg.a : null, foundAny: !!b, withoutLimit };
  }, before.id);

  expect(result.minT).toBe(13 * 60); // 13:00
  expect(result.minTUi).toBe(result.minT); // UI-variant (context menu) hanteert exact dezelfde grens
  expect(result.stillWid).toBe(before.wid); // bestaande (nu al begonnen) afspraak NIET automatisch verplaatst/verwijderd
  expect(result.withoutLimit).toBe(true); // sanity: zonder de grens is plaatsen sowieso mogelijk
  if (result.foundAny) expect(result.placedAt).toBeGreaterThanOrEqual(result.minT);
});

test("Handmatig een tijdstip in het verleden invullen voor een nieuwe afspraak van vandaag wordt geweigerd", async ({ page }) => {
  const state = seedState("technische-dienst", DAG);
  await resetServer(page.request, state);
  await page.clock.setFixedTime(new Date(`${DAG}T12:47:00+01:00`));
  await openApp(page, DAG);
  await page.evaluate(() => { S.date = D.jobs[0].date; S.tab = "opdrachten"; render(); });

  await page.locator('[data-act="newjob"]').click();
  await page.locator("#f_plate").fill("WO-20388");
  await page.locator("#f_from").fill("08:00"); // ruim voor 12:47 + voorbereidingstijd
  await page.locator('button[type="submit"]').click();

  await expect(page.locator("#dlgErr")).toBeVisible();
  await expect(page.locator("#dlgErr")).toContainText("al voorbij");

  const created = await page.evaluate(() => D.jobs.some((j) => j.plate === "WO-20388"));
  expect(created).toBe(false); // niets opgeslagen: de afwijzing voorkomt de afspraak volledig
});

test("Hetzelfde tijdstip op een andere dag dan vandaag is wel gewoon toegestaan", async ({ page }) => {
  const state = seedState("technische-dienst", DAG);
  await resetServer(page.request, state);
  await page.clock.setFixedTime(new Date(`${DAG}T12:47:00+01:00`));
  await openApp(page, DAG);

  const morgen = await page.evaluate((d) => addDays(d, 1), DAG);
  await page.evaluate(() => { S.tab = "opdrachten"; render(); });
  await page.locator('[data-act="newjob"]').click();
  await page.locator("#f_date").fill(morgen);
  await page.locator("#f_plate").fill("WO-20477");
  await page.locator("#f_from").fill("08:00");
  await page.locator('button[type="submit"]').click();

  await expect(page.locator("#dlgErr")).toBeHidden();
  const created = await page.evaluate(() => D.jobs.some((j) => j.plate === "WO-20477"));
  expect(created).toBe(true);
});
