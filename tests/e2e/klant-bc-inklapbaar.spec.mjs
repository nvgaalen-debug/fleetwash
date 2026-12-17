// Het "Business Central"-blok in het klantformulier (editCus() in js/04-weergave-beheer.js) is een
// inklapbaar blok (fieldHtml() type 'group' in js/05-import-en-bc.js) geworden, met klantgegevens en
// adres er vóór in plaats van ertussen. Deze test dekt: (1) bij een nieuwe klant begint het blok
// dicht, (2) bij een bestaande klant met een afwijkende BC-instelling staat het al open, en (3) een
// waarde die je intypt terwijl het blok open is, wordt ook echt opgeslagen (de generieke
// formulier-engine moet geneste group-velden meenemen bij valideren/opslaan, zie flattenFields()).
import { test, expect } from "@playwright/test";
import { addDaysStr, seedState, resetServer, openApp } from "./support.mjs";

const DAG = addDaysStr(60);

test("Business Central-blok bij een klant: dicht bij nieuw, open bij een bestaande afwijkende instelling, en opslaan werkt", async ({ page }) => {
  const state = seedState("moeilijk", DAG);
  await resetServer(page.request, state);
  await openApp(page, DAG);

  // 1. Nieuwe klant: het blok begint dicht.
  await page.evaluate(() => editCus(null));
  const group = page.locator(".fld.group");
  await expect(group).toBeVisible();
  await expect(group).not.toHaveAttribute("open", "");
  await page.locator('[data-act="dlgx"]').click();

  // 2. Bestaande klant zonder afwijkende BC-instelling: blok blijft dicht.
  const id = await page.evaluate(() => D.customers[0].id);
  await page.evaluate(id => editCus(id), id);
  await expect(page.locator(".fld.group")).not.toHaveAttribute("open", "");
  await page.locator('[data-act="dlgx"]').click();

  // 3. Zet een debiteurnummer op die klant; bij opnieuw openen moet het blok nu vanzelf open staan,
  // én het veld moet de eerder opgeslagen waarde tonen.
  await page.evaluate(id => { D.customers.find(c => c.id === id).bcNo = "D10099"; save(); }, id);
  await page.evaluate(id => editCus(id), id);
  await expect(page.locator(".fld.group")).toHaveAttribute("open", "");
  await expect(page.locator("#f_bcNo")).toHaveValue("D10099");

  // 4. Wijzig de waarde terwijl het blok open is en sla op: de nieuwe waarde moet echt wegschrijven
  // (bewijst dat de generieke formulier-engine het geneste group-veld meeneemt bij opslaan).
  await page.locator("#f_bcNo").fill("D20042");
  await page.locator('button[type="submit"]').click();
  const saved = await page.evaluate(id => D.customers.find(c => c.id === id).bcNo, id);
  expect(saved).toBe("D20042");
});
