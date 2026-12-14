// Feature-aanvraag van de gebruiker: als je een NIEUWE afspraak expliciet bij een bepaalde collega
// plant ("Nieuwe afspraak voor X"), terwijl er voor diezelfde klant/locatie die dag al een afspraak
// bij een ANDERE collega staat, plaatste autoPlan()/enforceVisits() (js/02-planning-engine.js) 'm
// voorheen stilletjes bij die andere collega - bezoeken op dezelfde locatie worden altijd bij elkaar
// gehouden. Dat gebeurt nu niet meer ongevraagd: editJob()'s onSave (js/04-weergave-beheer.js) vraagt
// eerst om bevestiging. "Ja" plaatst de afspraak direct bij de bestaande collega. "Nee" houdt ze
// bewust gescheiden door BEIDE afspraken vast te zetten bij hun eigen collega, zodat een volgende
// automatische herberekening ze niet alsnog samenvoegt.
import { test, expect } from "@playwright/test";
import { seedState, resetServer, openApp, routes, workerOf } from "./support.mjs";

const DAG = "2026-12-17";

test.beforeEach(async ({ request, page }) => {
  await resetServer(request, seedState("moeilijk", DAG));
  await page.clock.setFixedTime(new Date(`${DAG}T08:00:00+01:00`));
});

test("melding bij 'ja': nieuwe afspraak komt bij de collega die er al staat, en de melding noemt klant en beide collega's", async ({ page }) => {
  await openApp(page, DAG);

  const { widA, otherWid, klant } = await page.evaluate(() => {
    if (!hasPlan(S.date)) autoPlan(S.date);
    const P = D.plans[S.date];
    const widA = Object.keys(P.routes).find(w => P.routes[w].includes("O-101-AA"));
    const otherWid = D.workers.map(w => w.id).find(id => id !== widA);
    const klant = CUS[LOC["L0"].customerId].name;
    return { widA, otherWid, klant };
  });
  expect(widA).toBeTruthy();
  expect(otherWid).toBeTruthy();

  let dialogMessage = null;
  page.removeAllListeners("dialog");
  page.once("dialog", d => { dialogMessage = d.message(); d.accept(); });

  await page.evaluate(({ otherWid }) => {
    editJob(null, { locationId: "L0", _place: { wid: otherWid, at: null } });
  }, { otherWid });
  await expect(page.locator(".dlg h3")).toContainText("Nieuwe afspraak voor");
  await page.locator("#f_plate").fill("O-999-ZZ");
  await page.locator('button[type="submit"]').click();

  await expect.poll(() => dialogMessage).not.toBeNull();
  const namenA = await page.evaluate(id => WRK[id].name, widA);
  const namenB = await page.evaluate(id => WRK[id].name, otherWid);
  expect(dialogMessage).toContain(klant);
  expect(dialogMessage).toContain(namenA);
  expect(dialogMessage).toContain(namenB);

  // "Ja" bevestigd: de nieuwe afspraak staat bij de collega die er al stond, niet bij de oorspronkelijk gekozene.
  await expect(page.locator("#toast")).toContainText("ingepland bij");
  const nieuwId = await page.evaluate(() => D.jobs.find(j => j.plate === "O-999-ZZ").id);
  expect(await workerOf(page, DAG, nieuwId)).toBe(widA);
});

test("melding bij 'nee': beide afspraken blijven gescheiden en worden allebei vastgezet", async ({ page }) => {
  await openApp(page, DAG);

  const { widA, otherWid } = await page.evaluate(() => {
    if (!hasPlan(S.date)) autoPlan(S.date);
    const P = D.plans[S.date];
    const widA = Object.keys(P.routes).find(w => P.routes[w].includes("O-101-AA"));
    const otherWid = D.workers.map(w => w.id).find(id => id !== widA);
    return { widA, otherWid };
  });

  page.removeAllListeners("dialog");
  page.once("dialog", d => d.dismiss());

  await page.evaluate(({ otherWid }) => {
    editJob(null, { locationId: "L0", _place: { wid: otherWid, at: null } });
  }, { otherWid });
  await page.locator("#f_plate").fill("O-998-ZZ");
  await page.locator('button[type="submit"]').click();
  await expect(page.locator("#toast")).toContainText("vastgezet");

  const nieuwId = await page.evaluate(() => D.jobs.find(j => j.plate === "O-998-ZZ").id);
  // De nieuwe afspraak staat bij de oorspronkelijk gekozen collega (niet omgezet naar de bestaande).
  expect(await workerOf(page, DAG, nieuwId)).toBe(otherWid);
  // De bestaande afspraken bij L0 staan nog steeds bij hun eigen collega.
  expect(await workerOf(page, DAG, "O-101-AA")).toBe(widA);
  expect(await workerOf(page, DAG, "O-102-AA")).toBe(widA);

  const pins = await page.evaluate(id => D.plans[id].pinned, DAG);
  expect(pins[nieuwId]).toBe(otherWid);
  expect(pins["O-101-AA"]).toBe(widA);

  // Een volgende automatische herberekening mag de gescheiden collega's niet alsnog samenvoegen.
  await page.evaluate(() => { replan([S.date]); });
  expect(await workerOf(page, DAG, nieuwId)).toBe(otherWid);
  expect(await workerOf(page, DAG, "O-101-AA")).toBe(widA);
});

test("geen melding als de locatie die dag nog geen afspraak bij een andere collega heeft", async ({ page }) => {
  // Andere dag dan DAG: in deze fixture heeft elke locatie op DAG al een afspraak, dus voor een
  // schone "geen bestaande afspraak"-situatie een dag zonder enige opdracht gebruiken.
  const LEGE_DAG = "2026-12-18";
  await resetServer(page.request, seedState("moeilijk", DAG));
  await openApp(page, LEGE_DAG);

  const chosenWid = await page.evaluate(() => D.workers[0].id);

  let dialogSeen = false;
  page.removeAllListeners("dialog");
  page.on("dialog", d => { dialogSeen = true; d.accept(); });

  await page.evaluate(({ chosenWid }) => {
    editJob(null, { locationId: "L4", _place: { wid: chosenWid, at: null } });
  }, { chosenWid });
  await page.locator("#f_plate").fill("O-997-ZZ");
  await page.locator('button[type="submit"]').click();
  await expect(page.locator("#toast")).toContainText("ingepland bij");

  expect(dialogSeen).toBe(false);
});
