// Klanthandtekening bij "gereed melden" in de medewerker-app: verplicht vóórdat een afspraak als
// gereed gemeld kan worden (zie medewerker.html: carHtml()/doSign() en api/src/functions/planning.mjs:
// /api/melding). Dit bestand test de medewerker-kant (UI) en, via de API, dat het eindresultaat klopt
// (naam, akkoordtekst, bevroren werkbon-snapshot) en dat de planner de handtekening kan terugzien.
import { test, expect } from "@playwright/test";
import { addDaysStr, resetServer, offline, openApp, seedState, synced, workerOf } from "./support.mjs";

const TOKEN = "e2etokenhandtekening01";
const DAG = addDaysStr(60);

async function publiceerRit(request) {
  const pub = await request.post("/api/publiceer", {
    data: {
      tokens: [{ token: TOKEN, wid: "w1", name: "Robin" }],
      days: [{
        date: DAG,
        routes: [{
          worker: { id: "w1", name: "Robin" },
          visits: [{
            nr: 1, arrive: "08:00", start: "08:00", end: "08:45", customer: "Waterschap Oost", contact: "Mila Koster",
            address: "Leeghwaterlaan 3", postcode: "7200 AB", city: "Zutphen",
            jobs: [{ id: "S0000018", plate: "S0000018", vehicle: "", type: "Nieuwe installatie", duration: 90, window: "08:30–10:00", start: "08:00", end: "08:45", notes: "Let op hoogspanningskast" }],
          }],
        }],
      }],
    },
  });
  expect(pub.ok()).toBe(true);
}

async function tekenCanvas(page) {
  const box = await page.locator("#signpad").boundingBox();
  await page.mouse.move(box.x + 10, box.y + 10);
  await page.mouse.down();
  await page.mouse.move(box.x + 50, box.y + 30);
  await page.mouse.move(box.x + 90, box.y + 10);
  await page.mouse.up();
}

test("gereed melden opent verplicht een ondertekenstap; zonder naam of zonder tekenen lukt het niet", async ({ page, request }) => {
  await resetServer(request);
  await publiceerRit(request);
  await offline(page);
  await page.goto(`/medewerker.html?t=${TOKEN}`);
  await page.locator(`[data-act=goto][data-date="${DAG}"]`).click();

  await page.locator(`[data-act=done][data-id="S0000018"]`).click();
  await expect(page.getByText(/Met mijn handtekening bevestig ik/)).toBeVisible();
  await expect(page.locator("#signName")).toHaveValue("Mila Koster"); // vooringevuld met de contactpersoon

  // Zonder te tekenen: blijft in de ondertekenstap, geen melding verstuurd.
  await page.locator(`[data-act=signok][data-id="S0000018"]`).click();
  await expect(page.getByText("Laat de klant hierboven")).toBeVisible();
  await expect(page.locator("#signName")).toBeVisible();

  // Wel tekenen, maar naam wegvegen: ook geweigerd.
  await tekenCanvas(page);
  await page.locator("#signName").fill("");
  await page.locator(`[data-act=signok][data-id="S0000018"]`).click();
  await expect(page.getByText("Vul de naam van de ondertekenaar in")).toBeVisible();
  await expect(page.locator("#signName")).toBeVisible();
});

test("geldige handtekening meldt gereed, toont de ondertekenaar, en legt de akkoordtekst en een bevroren werkbon-snapshot vast", async ({ page, request }) => {
  await resetServer(request);
  await publiceerRit(request);
  await offline(page);
  await page.goto(`/medewerker.html?t=${TOKEN}`);
  await page.locator(`[data-act=goto][data-date="${DAG}"]`).click();

  await page.locator(`[data-act=done][data-id="S0000018"]`).click();
  await page.locator("#signName").fill("J. de Vries");
  await tekenCanvas(page);
  await page.locator(`[data-act=signok][data-id="S0000018"]`).click();

  await expect(page.getByText(/Gereed om/)).toBeVisible();
  await expect(page.getByText("Ondertekend door J. de Vries")).toBeVisible();

  // De server heeft de akkoordtekst zelf vastgelegd (niet die van de client) en een bevroren
  // snapshot van de werkbon bewaard.
  const status = await (await request.get(`/api/status?date=${DAG}`)).json();
  const sig = status.status.S0000018.signature;
  expect(sig.naam).toBe("J. de Vries");
  expect(sig.werkbon).toBe("S0000018");
  expect(sig.tekst).toMatch(/op deze werkbon vermelde werkzaamheden/);
  expect(sig.versie.plate).toBe("S0000018");
  expect(sig.versie.notes).toBe("Let op hoogspanningskast");
  expect(sig.img).toMatch(/^data:image\/png;base64,/);
});

test("de planner kan de handtekening bij een afspraak terugzien, met de bevroren werkbongegevens", async ({ page, browser, request }) => {
  await resetServer(request, seedState("moeilijk", DAG));
  await openApp(page, DAG);
  await synced(page);

  // Publiceer naar medewerkers zoals een echte planner dat doet, en haal de link van de medewerker
  // op die O-101-AA rijdt.
  await page.getByRole("button", { name: "Publiceer naar medewerkers" }).click();
  await page.locator("#modal").getByRole("button", { name: "Publiceren" }).click();
  await expect(page.locator("#toast")).toContainText(/ublic/);
  const wid = await workerOf(page, DAG, "O-101-AA");
  const token = await page.evaluate(w => WRK[w].token, wid);

  // Medewerker tekent op zijn telefoon voor de afspraak.
  const ctx = await browser.newContext({ locale: "nl-NL", timezoneId: "Europe/Amsterdam" });
  const tel = await ctx.newPage();
  await offline(tel);
  await tel.goto(`/medewerker.html?t=${token}`);
  await tel.locator(`[data-act=goto][data-date="${DAG}"]`).click();
  await tel.locator(`[data-act=done][data-id="O-101-AA"]`).click();
  await tel.locator("#signName").fill("Klant Zelf");
  await tekenCanvas(tel);
  await tel.locator(`[data-act=signok][data-id="O-101-AA"]`).click();
  await expect(tel.getByText("Ondertekend door Klant Zelf")).toBeVisible();
  await ctx.close();

  // Planner ververst en kan de handtekening bekijken.
  await page.getByRole("button", { name: "Ververs" }).click();
  await page.locator(`button.tl-who[data-wid="${wid}"]`).click();
  await expect(page.locator(`[data-act=viewsign][data-id="O-101-AA"]`)).toBeVisible();
  await page.locator(`[data-act=viewsign][data-id="O-101-AA"]`).click();
  await expect(page.locator("#modal")).toContainText("Klant Zelf");
  await expect(page.locator("#modal img")).toBeVisible();

  // Vanuit datzelfde scherm kan de planner de werkbon als PDF downloaden.
  const downloadPromise = page.waitForEvent("download");
  await page.locator(`#modal [data-act=werkbon][data-id="O-101-AA"]`).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe("Werkbon-O-101-AA.pdf");
  const pad = await download.path();
  const fs = await import("node:fs");
  const buf = fs.readFileSync(pad);
  expect(buf.subarray(0, 5).toString("latin1")).toBe("%PDF-");
});

test("gereed melden zonder handtekening (klant weigert): status 'niet ondertekend' met reden, en een notitie achteraf vereist geen nieuwe handtekening", async ({ page, request }) => {
  await resetServer(request);
  await publiceerRit(request);
  await offline(page);
  await page.goto(`/medewerker.html?t=${TOKEN}`);
  await page.locator(`[data-act=goto][data-date="${DAG}"]`).click();

  await page.locator(`[data-act=done][data-id="S0000018"]`).click();
  await page.locator(`[data-act=geensign][data-id="S0000018"]`).click();
  await page.locator('input[name="geenreden"][value="Klant weigert te tekenen"]').check();
  await page.locator(`[data-act=skipsignok][data-id="S0000018"]`).click();

  await expect(page.getByText(/Gereed om/)).toBeVisible();
  await expect(page.getByText("Niet ondertekend: Klant weigert te tekenen")).toBeVisible();

  // Achteraf een notitie toevoegen vereist GEEN nieuwe ondertekenstap (direct een tekstveld, geen canvas).
  await page.locator(`[data-act=note][data-id="S0000018"]`).click();
  await expect(page.locator("#signpad")).toHaveCount(0);
  await page.locator("#note").fill("Later telefonisch bevestigd door de klant");
  await page.locator(`[data-act=savenote][data-id="S0000018"]`).click();
  await expect(page.getByText("Niet ondertekend: Klant weigert te tekenen")).toBeVisible();
  await expect(page.getByText("Later telefonisch bevestigd door de klant")).toBeVisible();

  const status = await (await request.get(`/api/status?date=${DAG}`)).json();
  const s = status.status.S0000018;
  expect(s.ondertekend).toBe(false);
  expect(s.reason).toBe("Klant weigert te tekenen");
  expect(s.note).toBe("Later telefonisch bevestigd door de klant");
  expect(s.signature).toBeUndefined();
});

test("'Anders' als reden vereist een toelichting", async ({ page, request }) => {
  await resetServer(request);
  await publiceerRit(request);
  await offline(page);
  await page.goto(`/medewerker.html?t=${TOKEN}`);
  await page.locator(`[data-act=goto][data-date="${DAG}"]`).click();

  await page.locator(`[data-act=done][data-id="S0000018"]`).click();
  await page.locator(`[data-act=geensign][data-id="S0000018"]`).click();
  await page.locator('input[name="geenreden"][value="Anders"]').check();
  await page.locator(`[data-act=skipsignok][data-id="S0000018"]`).click();
  await expect(page.getByText("Geef bij 'Anders' een toelichting")).toBeVisible();
  await expect(page.locator("#geennote")).toBeVisible();

  await page.locator("#geennote").fill("Werkplek niet bereikbaar door wegwerkzaamheden");
  await page.locator(`[data-act=skipsignok][data-id="S0000018"]`).click();
  await expect(page.getByText("Niet ondertekend: Anders")).toBeVisible();
});

test("een notitie bijwerken op een al ondertekende afspraak laat de handtekening ongemoeid (geen nieuwe ondertekenstap)", async ({ page, request }) => {
  await resetServer(request);
  await publiceerRit(request);
  await offline(page);
  await page.goto(`/medewerker.html?t=${TOKEN}`);
  await page.locator(`[data-act=goto][data-date="${DAG}"]`).click();

  await page.locator(`[data-act=done][data-id="S0000018"]`).click();
  await page.locator("#signName").fill("J. de Vries");
  await tekenCanvas(page);
  await page.locator(`[data-act=signok][data-id="S0000018"]`).click();
  await expect(page.getByText("Ondertekend door J. de Vries")).toBeVisible();

  await page.locator(`[data-act=note][data-id="S0000018"]`).click();
  await expect(page.locator("#signpad")).toHaveCount(0);
  await page.locator("#note").fill("Achteraf: nog een plekje gemist, alsnog gedaan");
  await page.locator(`[data-act=savenote][data-id="S0000018"]`).click();

  const status = await (await request.get(`/api/status?date=${DAG}`)).json();
  const s = status.status.S0000018;
  expect(s.ondertekend).toBe(true);
  expect(s.signature.naam).toBe("J. de Vries");
  expect(s.note).toBe("Achteraf: nog een plekje gemist, alsnog gedaan");
});

test("opnieuw ondertekenen na 'ongedaan maken' bewaart de eerdere ondertekening in de geschiedenis", async ({ page, request }) => {
  await resetServer(request);
  await publiceerRit(request);
  await offline(page);
  await page.goto(`/medewerker.html?t=${TOKEN}`);
  await page.locator(`[data-act=goto][data-date="${DAG}"]`).click();

  await page.locator(`[data-act=done][data-id="S0000018"]`).click();
  await page.locator("#signName").fill("Eerste Klant");
  await tekenCanvas(page);
  await page.locator(`[data-act=signok][data-id="S0000018"]`).click();
  await expect(page.getByText("Ondertekend door Eerste Klant")).toBeVisible();

  await page.locator(`[data-act=undo][data-id="S0000018"]`).click();
  await page.locator(`[data-act=done][data-id="S0000018"]`).click();
  await page.locator("#signName").fill("Tweede Klant");
  await tekenCanvas(page);
  await page.locator(`[data-act=signok][data-id="S0000018"]`).click();
  await expect(page.getByText("Ondertekend door Tweede Klant")).toBeVisible();

  const lijst = await (await request.get(`/api/handtekening?date=${DAG}&jobId=S0000018&lijst=1`)).json();
  expect(lijst.items.length).toBe(2);
  expect(new Set(lijst.items.map((i) => i.naam))).toEqual(new Set(["Eerste Klant", "Tweede Klant"]));
});

test("probleem melden vereist geen handtekening", async ({ page, request }) => {
  await resetServer(request);
  await publiceerRit(request);
  await offline(page);
  await page.goto(`/medewerker.html?t=${TOKEN}`);
  await page.locator(`[data-act=goto][data-date="${DAG}"]`).click();

  await page.locator(`[data-act=issue][data-id="S0000018"]`).click();
  await page.locator(`[data-act=sendissue][data-id="S0000018"]`).click();
  await expect(page.getByText("Probleem gemeld").or(page.locator(".state.bad"))).toBeVisible();
});
