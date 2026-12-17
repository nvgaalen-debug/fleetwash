// Feature: wanneer een bezoek (meerdere opdrachten bij dezelfde klant/locatie, zie visitMapDay())
// nergens gecombineerd past, kan "Slim voorstel" voorstellen om de opdrachten LOS van elkaar in te
// plannen (proposeSplit() in js/03-medewerker-en-voorstellen.js). Dit is bewust geen automatisch
// gedrag van autoPlan() — de planner ziet het voorstel, met een duidelijke waarschuwing dat dit
// twee bezoeken wordt, en kiest zelf of hij het toepast. Toepassen gebeurt alles-of-niets: lukt één
// van de opdrachten niet (meer), dan wordt niets gewijzigd.
import { test, expect } from "@playwright/test";
import { addDaysStr, seedState, resetServer, openApp } from "./support.mjs";

const DAG = addDaysStr(60);

test("Slim voorstel biedt 'los van elkaar inplannen' aan als het bezoek nergens gecombineerd past, maar wel apart", async ({ page }) => {
  const state = seedState("technische-dienst", DAG);
  await resetServer(page.request, state);
  await openApp(page, DAG);

  const info = await page.evaluate(() => {
    // Twee specialismen die niemand allebei heeft: Robin (skill "gas") kan alleen job1, een nieuwe
    // collega met skill "wit" kan alleen job2. Combineren kan dus nooit (niemand heeft beide
    // vaardigheden); los van elkaar kan allebei, elk bij zijn eigen specialist, op een lege dag.
    D.workers.push({ id: "W2", name: "Sanne Wit", start: "07:30", end: "16:00", lat: 52.09, lng: 5.12, days: [1, 2, 3, 4, 5], skills: ["wit"] });
    D.types.push({ id: "witgoed", name: "Witgoedreparatie", dur: 40, skill: "wit" });

    const reparatie = D.jobs.find((j) => j.plate === "WO-20103"); // Fam. Al-Amin, Castellumlaan 5 Houten
    reparatie.type = "witgoed"; // zodat dit de "skill wit"-opdracht wordt i.p.v. de gas-opdracht hieronder
    reparatie.from = ""; reparatie.to = ""; // geen eigen tijdvak nodig voor dit scenario

    const nj = { id: uid("j"), plate: "WO-20199", vehicle: "", locationId: reparatie.locationId, date: reparatie.date, type: "cv-onderhoud" /* skill "gas" */, from: "", to: "", duration: "", priority: 2, notes: "" };
    D.jobs.push(nj);
    index();
    visitReset();

    openPropose([nj.id]);
    const modalHtml = document.querySelector("#modal").innerHTML;
    const split = PROP ? PROP.split : null;
    const combinedCands = PROP ? PROP.cands.length : null;

    return { newId: nj.id, reparatieId: reparatie.id, split, combinedCands, modalHtml };
  });

  // Gecombineerd past het nergens (niemand heeft beide vaardigheden) — dat is de voorwaarde voor dit scenario.
  expect(info.combinedCands).toBe(0);
  // Los van elkaar is wél een voorstel gevonden, voor beide opdrachten.
  expect(info.split).not.toBeNull();
  expect(info.split.map((p) => p.id).sort()).toEqual([info.newId, info.reparatieId].sort());
  // De modal toont de sectie met de verplichte waarschuwing over extra reistijd/twee bezoeken.
  expect(info.modalHtml).toContain("Los van elkaar inplannen");
  expect(info.modalHtml).toMatch(/2 afzonderlijke bezoeken/);
  expect(info.modalHtml).toMatch(/extra reistijd/);

  // Toepassen: beide opdrachten moeten nu bij hun eigen specialist staan, los van elkaar, en vastgezet.
  const after = await page.evaluate(() => {
    applySplit();
    return { propClosed: PROP === null, modalHidden: document.querySelector("#modal").hidden };
  });
  // Op plate zoeken, niet op type: de fixture heeft al een bestaande cv-onderhoud-opdracht (WO-20101)
  // naast onze nieuwe (WO-20199), en find() op type zou per ongeluk de verkeerde kunnen pakken.
  const ids = await page.evaluate(() => ({ gasId: D.jobs.find((j) => j.plate === "WO-20199").id, witId: D.jobs.find((j) => j.plate === "WO-20103").id }));
  const placement = await page.evaluate(
    ({ ids, d }) => {
      const P = D.plans[d];
      const widOf = (id) => Object.keys(P.routes || {}).find((w) => (P.routes[w] || []).includes(id)) || null;
      return { widGas: widOf(ids.gasId), widWit: widOf(ids.witId), pinGas: P.pinned[ids.gasId], pinWit: P.pinned[ids.witId] };
    },
    { ids, d: DAG }
  );

  expect(after.propClosed).toBe(true);
  expect(after.modalHidden).toBe(true);
  expect(placement.widGas).toBe("R"); // Robin heeft skill "gas"
  expect(placement.widWit).toBe("W2"); // Sanne heeft skill "wit"
  expect(placement.pinGas).toBe("R");
  expect(placement.pinWit).toBe("W2");
});

test("Slim voorstel meldt duidelijk als zelfs los van elkaar geen van beide opdrachten past", async ({ page }) => {
  const state = seedState("technische-dienst", DAG);
  await resetServer(page.request, state);
  await openApp(page, DAG);

  const info = await page.evaluate(() => {
    // Een vaardigheid die niemand heeft: deze ene opdracht past dus ook helemaal los van het bezoek nooit, bij niemand.
    D.types.push({ id: "onmogelijk", name: "Onbestaande specialiteit", dur: 30, skill: "nergens-aanwezig" });
    const reparatie = D.jobs.find((j) => j.plate === "WO-20103");
    const nj = { id: uid("j"), plate: "WO-20198", vehicle: "", locationId: reparatie.locationId, date: reparatie.date, type: "onmogelijk", from: "", to: "", duration: "", priority: 2, notes: "" };
    D.jobs.push(nj);
    index();
    visitReset();

    openPropose([nj.id]);
    return { combinedCands: PROP ? PROP.cands.length : null, split: PROP ? PROP.split : "ONGEDEFINIEERD", modalHtml: document.querySelector("#modal").innerHTML };
  });

  expect(info.combinedCands).toBe(0);
  expect(info.split).toBeNull();
  expect(info.modalHtml).toContain("Los van elkaar inplannen");
  expect(info.modalHtml).toMatch(/Ook los van elkaar is er .* geen haalbare plek gevonden/);
});
