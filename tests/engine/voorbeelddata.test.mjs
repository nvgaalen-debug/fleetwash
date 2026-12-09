// Voorbeelddata herstellen: elk profiel krijgt zijn eigen, passende voorbeelddata (geen kentekens/auto's bij schoonmaak).
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { engine } from "./lib.mjs";

describe("Voorbeelddata per profiel", () => {
  test("zonder profiel-id (en standaardprofiel wassen): ongewijzigde wasdata", () => {
    const E = engine();
    const dates = E.call("T_sample");
    assert.equal(dates.length, 2);
    assert.equal(dates[0], "2026-10-29");
    const R = E.call("T_routes", dates[0]); // nog niet gepland, maar D moet bestaan
    assert.deepEqual(Object.keys(R).sort(), ["w1", "w2", "w3", "w4", "w5"]);
  });

  test("profiel schoonmaak-gebouwen: eigen klanten, ruimtes en medewerkers, alles plant", () => {
    const E = engine();
    const dates = E.call("T_sample", "schoonmaak-gebouwen");
    assert.equal(dates.length, 2);
    for (const date of dates) {
      const before = E.call("T_routes", date);
      assert.deepEqual(Object.values(before).flat(), []);
      const total = E.call("T_state", date).jobs.filter(j => j.date === date).length;
      E.call("T_plan", date);
      const m = E.call("T_metrics", date);
      assert.ok(m.feasible, `plan op ${date} is haalbaar`);
      assert.equal(m.split, 0);
      assert.equal(m.cars, total, `alles ingepland op ${date}`);
    }
  });

  test("schoonmaak-profiel gebruikt geen kentekens of auto-termen in de voorbeelddata", () => {
    const E = engine();
    E.call("T_sample", "schoonmaak-gebouwen");
    const jobs = E.call("T_state").jobs;
    assert.ok(jobs.length > 0);
    for (const j of jobs) {
      assert.doesNotMatch(j.plate, /^[A-Z]{2}-\d{3}-[A-Z]$/, "geen kentekenformaat als ruimtecode");
      assert.doesNotMatch(String(j.vehicle || ""), /VW|Toyota|Kia|Skoda|Peugeot|Volvo|Tesla|Renault|BMW|Audi|Transit|Sprinter|Crafter|Jumper/i);
    }
  });

  test("onbekend profiel-id valt terug op wassen (zoals profielKies zelf ook doet)", () => {
    const E = engine();
    const dates = E.call("T_sample", "niet-bestaand-profiel");
    assert.equal(dates[0], "2026-10-29");
  });

  test("profiel technische-dienst: eigen klussen bij klanten thuis, alles plant", () => {
    const E = engine();
    const dates = E.call("T_sample", "technische-dienst");
    assert.equal(dates.length, 2);
    for (const date of dates) {
      const total = E.call("T_state", date).jobs.filter(j => j.date === date).length;
      E.call("T_plan", date);
      const m = E.call("T_metrics", date);
      assert.ok(m.feasible, `plan op ${date} is haalbaar`);
      assert.equal(m.split, 0);
      assert.equal(m.cars, total, `alles ingepland op ${date}`);
    }
    const jobs = E.call("T_state").jobs;
    for (const j of jobs) {
      assert.doesNotMatch(j.plate, /^[A-Z]{2}-\d{3}-[A-Z]$/, "geen kentekenformaat als ordernummer");
      assert.doesNotMatch(String(j.vehicle || ""), /VW|Toyota|Kia|Skoda|Peugeot|Volvo|Tesla|Renault|BMW|Audi|Transit|Sprinter|Crafter|Jumper/i);
    }
  });
});

describe("Voorbeelddata herstellen (echte knop): datums schuiven mee naar vandaag", () => {
  test("eerste klusdatum valt op de opgegeven dag, de rest schuift evenveel mee", () => {
    const E = engine();
    const VANDAAG = "2026-12-14"; // een maandag, dus geen weekendcorrectie nodig in deze test
    const dates = E.call("T_sampleVandaag", "wassen", VANDAAG);
    assert.equal(dates[0], VANDAAG);
    // Oorspronkelijk lag de tweede klusdag (B) één dag na de eerste (A); dat moet zo blijven.
    assert.equal(dates[1], "2026-12-15");
    // Verlof dat oorspronkelijk 6 dagen na de eerste klusdag begon (a_s3, 2026-11-04 t.o.v. A=2026-10-29),
    // moet na het schuiven nog steeds 6 dagen na VANDAAG beginnen.
    const afw = E.call("T_state").absences.find(a => a.id === "a_s3");
    assert.equal(afw.from, "2026-12-20"); // VANDAAG (2026-12-14) + 6 dagen
  });

  test("valt 'vandaag' in het weekend, dan begint de voorbeelddata op de eerstvolgende werkdag", () => {
    const E = engine();
    const dates = E.call("T_sampleVandaag", "technische-dienst", "2026-12-13"); // een zondag
    assert.equal(dates[0], "2026-12-14"); // de maandag erna
  });

  test("werkt voor alle drie de profielen en blijft intern consistent (alles nog plant)", () => {
    for (const prof of ["wassen", "schoonmaak-gebouwen", "technische-dienst"]) {
      const E = engine();
      const dates = E.call("T_sampleVandaag", prof, "2026-12-14");
      assert.equal(dates[0], "2026-12-14", prof);
      for (const date of dates) {
        E.call("T_plan", date);
        const m = E.call("T_metrics", date);
        assert.ok(m.feasible, `${prof} op ${date} is haalbaar`);
      }
    }
  });
});
