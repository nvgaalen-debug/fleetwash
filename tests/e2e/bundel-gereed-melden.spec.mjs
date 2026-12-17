// "Alles gereed melden": bij één bezoek met meerdere werkzaamheden (bijv. onderhoud + reparatie) kan
// de medewerker ze in één keer gereed melden, met één gedeelde handtekening (zie medewerker.html:
// S.bundle/visitHtml()/doBundleSign() en api/src/functions/planning.mjs: /api/werkbon?jobIds=). De
// losse Gereed/Opmerking/Probleem-knoppen per werkzaamheid blijven altijd beschikbaar voor het geval
// niet alles in één keer klaar is (bijv. een onderdeel ontbreekt bij één van de werkzaamheden).
import { test, expect } from "@playwright/test";
import { addDaysStr, resetServer, offline } from "./support.mjs";

const TOKEN = "e2etokenbundelgereed01";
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
            nr: 1, arrive: "11:30", start: "11:30", end: "12:40", customer: "Fam. de Wit", contact: "Dhr. de Wit",
            address: "Rubenslaan 44", postcode: "3523 BK", city: "Utrecht",
            jobs: [
              { id: "W03773", plate: "W03773", vehicle: "CV-ketel Nefit", type: "CV-onderhoud", duration: 40, window: "11:30–12:30", start: "11:30", end: "12:10", notes: "Let op hoogspanningskast" },
              { id: "W033232", plate: "W033232", vehicle: "Wasmachine Bosch", type: "Reparatie apparaat", duration: 30, window: "11:30–12:30", start: "12:10", end: "12:40", notes: "" },
            ],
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

test("twee werkzaamheden op één bezoek: alles in één keer gereed melden met één gedeelde handtekening", async ({ page, request }) => {
  await resetServer(request);
  await publiceerRit(request);
  await offline(page);
  await page.goto(`/medewerker.html?t=${TOKEN}`);
  await page.locator(`[data-act=goto][data-date="${DAG}"]`).click();

  // Vóórdat er iets gereed gemeld is: de bundel-knop staat er, én de losse knoppen per werkzaamheid
  // blijven gewoon bestaan.
  const bundleBtn = page.locator('[data-act=bundlestart]');
  await expect(bundleBtn).toHaveText(/Alles gereed melden \(2\)/);
  await expect(page.locator(`[data-act=done][data-id="W03773"]`)).toBeVisible();
  await expect(page.locator(`[data-act=done][data-id="W033232"]`)).toBeVisible();

  await bundleBtn.click();
  // Tijdens de bundel-ondertekenstap staan de losse werkzaamheden "op slot" (geen eigen knoppen meer).
  await expect(page.getByText(/Wordt hierboven samen met de rest van dit bezoek gereed gemeld/)).toHaveCount(2);
  await expect(page.locator(`[data-act=done][data-id="W03773"]`)).toHaveCount(0);

  await page.locator("#signName").fill("Dhr. de Wit");
  await tekenCanvas(page);
  await page.locator('[data-act=bundlesignok]').click();

  // Beide werkzaamheden staan nu apart als gereed gemeld, met dezelfde ondertekenaar.
  await expect(page.getByText(/Gereed om/)).toHaveCount(2);
  await expect(page.getByText("Ondertekend door Dhr. de Wit")).toHaveCount(2);
  await expect(page.locator('[data-act=bundlestart]')).toHaveCount(0);

  // De server heeft voor elke werkzaamheid zijn eigen meldingsrecord gemaakt, maar met exact dezelfde
  // tekening (naam + afbeelding) — dat is wat de gecombineerde werkbon straks als "gedeeld" herkent.
  const status = await (await request.get(`/api/status?date=${DAG}`)).json();
  const s1 = status.status.W03773.signature, s2 = status.status.W033232.signature;
  expect(s1.naam).toBe("Dhr. de Wit");
  expect(s2.naam).toBe("Dhr. de Wit");
  expect(s1.img).toBe(s2.img);
  expect(s1.id).not.toBe(s2.id);

  // En de gecombineerde werkbon-PDF voor dit bezoek is nu beschikbaar met één gedeelde ondertekening.
  const r = await request.get(`/api/werkbon?date=${DAG}&jobIds=W03773,W033232`);
  expect(r.status()).toBe(200);
  const buf = Buffer.from(await r.body());
  expect(buf.subarray(0, 5).toString("latin1")).toBe("%PDF-");
});

test("gedeeltelijk: één werkzaamheid gereed, de andere als probleem (verkeerd onderdeel) — bundel-knop verdwijnt vanzelf", async ({ page, request }) => {
  await resetServer(request);
  await publiceerRit(request);
  await offline(page);
  await page.goto(`/medewerker.html?t=${TOKEN}`);
  await page.locator(`[data-act=goto][data-date="${DAG}"]`).click();

  await expect(page.locator('[data-act=bundlestart]')).toHaveText(/Alles gereed melden \(2\)/);

  // Onderhoud (W03773) gewoon los gereed melden, zoals altijd.
  await page.locator(`[data-act=done][data-id="W03773"]`).click();
  await page.locator("#signName").fill("Dhr. de Wit");
  await tekenCanvas(page);
  await page.locator(`[data-act=signok][data-id="W03773"]`).click();
  await expect(page.getByText(/Gereed om/)).toBeVisible();

  // Nog maar één werkzaamheid open: de bundel-knop ("alles gereed melden") heeft dan geen zin meer en
  // is terecht verdwenen.
  await expect(page.locator('[data-act=bundlestart]')).toHaveCount(0);

  // Reparatie (W033232) kan niet: verkeerd onderdeel meegekregen (geen van de standaardredenen past,
  // dus "Anders" + een toelichting, net als in de echte app).
  await page.locator(`[data-act=issue][data-id="W033232"]`).click();
  await page.locator('input[name="rs"][value="Anders"]').check();
  await page.locator("#note").fill("Verkeerd onderdeel meegekregen");
  await page.locator(`[data-act=sendissue][data-id="W033232"]`).click();
  await expect(page.getByText("Verkeerd onderdeel meegekregen")).toBeVisible();

  const status = await (await request.get(`/api/status?date=${DAG}`)).json();
  expect(status.status.W03773.st).toBe("done");
  expect(status.status.W033232.st).toBe("issue");
  expect(status.status.W033232.reason).toBe("Anders");
  expect(status.status.W033232.note).toBe("Verkeerd onderdeel meegekregen");

  // De werkbon voor dit bezoek toont dan het uitgevoerde onderhoud mét handtekening, en de reparatie
  // als "nog niet uitgevoerd" met de reden — zie planning.mjs: werkbonPdf().
  const r = await request.get(`/api/werkbon?date=${DAG}&jobIds=W03773,W033232`);
  expect(r.status()).toBe(200);
});
