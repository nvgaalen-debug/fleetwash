// Bug: bij het plannen van een nieuwe afspraak voor vandaag bood de planner (rechtsklikmenu, Slim
// voorstel, "beste plek in de rit", automatisch plannen) tijdstippen aan die al voorbij waren (bijv.
// een nieuwe afspraak om 08:45 terwijl het al 12:47 was).
// Fix: minNewStart()/bestPos() in js/02-planning-engine.js weigeren voor een NIEUWE of GEWIJZIGDE
// afspraak van vandaag elke positie die start vóór nu + een minimale voorbereidingstijd
// (D.settings.voorbereidingMin, standaard 15 min). Dit geldt centraal voor alle manieren van
// (her)plaatsen. Bestaande afspraken die al ergens in de route staan (ook vóór dat tijdstip) worden
// hierdoor niet aangeraakt — alleen de keuze van een NIEUWE positie wordt beperkt. De allereerste,
// volledige planning van een dag (bijv. na "Voorbeelddata herstellen") is hiervan uitgezonderd
// (ALLOW_PAST_TODAY in autoPlan()), anders zou een dag die pas 's middags voor het eerst wordt
// gepland, nooit ochtendafspraken kunnen krijgen.
import { test, expect } from "@playwright/test";
import { seedState, resetServer, openApp } from "./support.mjs";

const DAG = "2026-12-17"; // datum uit de technische-dienst-testset

test("Nieuwe of verplaatste afspraak van vandaag mag niet vóór nu (+ voorbereidingstijd) worden gepland; bestaande afspraken blijven staan", async ({ page }) => {
  const state = seedState("technische-dienst", DAG);
  await resetServer(page.request, state);
  // Vaste klok: 12:47 op de dag van de testset zelf (dus "vandaag" == de dag met de opdrachten).
  await page.clock.setFixedTime(new Date(`${DAG}T12:47:00+01:00`));
  await openApp(page, DAG);

  // Laat de app de dag voor het eerst plannen (dit mag, ook al ligt 11:00 dan al "in het verleden" —
  // het is de allereerste planning van de dag, zie ALLOW_PAST_TODAY).
  await page.evaluate(() => { S.tab = "planning"; render(); });
  await expect(page.locator(".blk.job").first()).toBeVisible();

  const before = await page.evaluate(() => {
    const reparatie = D.jobs.find((j) => j.plate === "WO-20103"); // 11:00–13:00, dus al "voorbij"
    return { hasPlan: hasPlan(D.ui ? D.ui.date : S.date), wid: Object.keys(D.plans[reparatie.date].routes).find(w => D.plans[reparatie.date].routes[w].includes(reparatie.id)), id: reparatie.id };
  });
  expect(before.hasPlan).toBe(true); // de dag is nu "niet meer vers": vervolgacties vallen weer onder de grens
  expect(before.wid).toBeTruthy(); // de 11:00-afspraak kreeg gewoon een plek bij het eerste keer plannen

  const result = await page.evaluate((reparatieId) => {
    const minT = minNewStart([reparatieId]); // 12:47 + 15 min, naar boven afgerond op een kwartier = 13:15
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

  expect(result.minT).toBe(13 * 60 + 15); // 13:15
  expect(result.minTUi).toBe(result.minT); // UI-variant (context menu) hanteert exact dezelfde grens
  expect(result.stillWid).toBe(before.wid); // bestaande afspraak NIET automatisch verplaatst/verwijderd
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
