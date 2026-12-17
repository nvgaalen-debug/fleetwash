// Bug: "Slim voorstel" (openPropose() in js/03-medewerker-en-voorstellen.js) rekende alleen de
// aangeklikte opdracht door, ook als die opdracht deel uitmaakt van een groter "bezoek" (dezelfde
// klant + locatie, zie visitMapDay()/VISIT_GAP in js/02-planning-engine.js). Een opdracht zonder
// eigen tijd ("hele dag") kan daardoor samengevoegd zijn met een andere, wél tijdgebonden opdracht
// bij dezelfde klant. Rekende je dan alleen de losse opdracht door, dan leek een plek soms haalbaar
// ("medewerker X kan op tijdstip Y") terwijl dat in werkelijkheid niet zo is zodra het hele bezoek
// (dus ook de andere opdracht) daar moet passen — en "Toepassen" zou dan één opdracht verplaatsen
// zonder de andere mee te nemen, wat het bezoek alsnog uit elkaar trekt.
// Fix: openPropose() breidt de meegegeven opdracht(en) eerst uit tot het complete bezoek
// (expandVisits()), zodat de voorgestelde opties, de duur, het tijdvak en "Toepassen" altijd op
// het hele bezoek slaan.
import { test, expect } from "@playwright/test";
import { addDaysStr, seedState, resetServer, openApp } from "./support.mjs";

const DAG = addDaysStr(60);

test("Slim voorstel beoordeelt het hele bezoek, niet alleen de aangeklikte opdracht", async ({ page }) => {
  const state = seedState("technische-dienst", DAG);
  await resetServer(page.request, state);
  await openApp(page, DAG);

  const info = await page.evaluate(() => {
    // WO-20103: Fam. Al-Amin, Castellumlaan 5 Houten, "reparatie" (60 min, geen vaardigheid nodig), 11:00-13:00.
    const reparatie = D.jobs.find((j) => j.plate === "WO-20103");
    // Nieuwe opdracht voor dezelfde klant/locatie, zonder eigen tijd ("hele dag"), CV-onderhoud (45 min, vaardigheid "gas").
    const nj = { id: uid("j"), plate: "WO-20199", vehicle: "", locationId: reparatie.locationId, date: reparatie.date, type: "cv-onderhoud", from: "", to: "", duration: "", priority: 2, notes: "" };
    D.jobs.push(nj);
    index();
    visitReset(); // het bezoek-cachegeheugen (VC) kent de nieuwe opdracht nog niet; normaal doet replan()/autoPlan() dit.
    // Bevestig vooraf dat de engine ze inderdaad als één bezoek ziet (anders test dit niets).
    const sameVisit = visitIds(nj.id).includes(reparatie.id) && visitIds(reparatie.id).includes(nj.id);
    const totalDur = jobDur(nj) + jobDur(reparatie); // de werkelijke, samen op te tellen duur van het hele bezoek
    openPropose([nj.id]); // Slim voorstel wordt normaliter met alleen de aangeklikte opdracht aangeroepen.
    const noteEl = document.querySelector("#modal .note");
    return {
      sameVisit,
      newId: nj.id,
      reparatieId: reparatie.id,
      totalDur,
      ownDur: jobDur(nj),
      propIds: PROP ? PROP.ids.slice() : null,
      note: noteEl ? noteEl.textContent : null,
    };
  });

  expect(info.sameVisit).toBe(true);
  expect(info.propIds).not.toBeNull();
  // Beide opdrachten horen in het doorgerekende bezoek te zitten, niet alleen de aangeklikte.
  expect(info.propIds.sort()).toEqual([info.newId, info.reparatieId].sort());
  expect(info.totalDur).toBeGreaterThan(info.ownDur); // sanity: de twee opdrachten hebben samen meer werk dan de aangeklikte alleen
  // De duur van het HELE bezoek staat vermeld, niet alleen die van de aangeklikte opdracht.
  expect(info.note).toMatch(new RegExp(`${info.totalDur} min`));
  expect(info.note).not.toMatch(new RegExp(`${info.ownDur} min`));
  // Het getoonde tijdvak toont beide: het vaste venster van de reparatie én "hele dag" van de nieuwe opdracht.
  expect(info.note).toMatch(/11:00/);
  expect(info.note).toMatch(/hele dag/);
});
