// Laadt de planningsmotor van de app (js/01-kern.js en js/02-planning-engine.js) ongewijzigd in een eigen context,
// plus tests/engine/helpers.js. Elke aanroep van engine() geeft een schone, losse context.
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
export const root = path.resolve(here, "..", "..");
const APP_SCRIPTS = ["js/00-profiel.js", "profielen/wassen.js", "profielen/schoonmaak-gebouwen.js", "profielen/technische-dienst.js", "js/01-kern.js", "js/02-planning-engine.js"];

/* De testsets gebruiken vaste kalenderdatums (bijv. "2026-12-17", "2026-12-21") als testdag; de
   motor zet voor VANDAAG een ondergrens op basis van de echte kloktijd (nowFloor() in
   js/02-planning-engine.js, via todayIso()===date). Zonder ingreep klopt die vergelijking
   plotseling zodra de kalender de testdatum daadwerkelijk bereikt, en levert de CI-run dan ineens
   (onterecht) veel minder geplande bezoeken op dan de test verwacht (zo gebeurde op 2026-12-17
   zelf: "10/10 bezoeken" werd "2/10").
   Fix: de klok in de sandbox een vast aantal jaren terugschuiven (niet bevriezen op één moment —
   dat zou ook de eigen rekentijdbudgetten van de optimizer breken, zie PLAN_BUDGET_MS/Date.now()
   verderop in de motor, die anders nooit meer verlopen en de optimizer oneindig laten doorlopen).
   Met een vaste verschuiving blijft verstreken tijd kloppen (voor die budgetten), maar valt
   "vandaag" in de sandbox altijd ruim vóór elk testjaar — en blijft dat zo, voor altijd, omdat
   beide klokken even snel lopen. */
const SHIFT_MS = 30 * 365.25 * 24 * 3600 * 1000; // ~30 jaar
const RealDate = Date;
class ShiftedDate extends RealDate {
  constructor(...args) {
    if (args.length === 0) super(ShiftedDate.now());
    else super(...args);
  }
  static now() {
    return RealDate.now() - SHIFT_MS;
  }
}

export function fixture(name) {
  return JSON.parse(fs.readFileSync(path.join(root, "tests", "fixtures", name + ".json"), "utf8"));
}

export function engine() {
  const noop = () => {};
  const el = () => ({ style: {}, classList: { add: noop, remove: noop, toggle: noop }, addEventListener: noop, appendChild: noop, setAttribute: noop });
  const ctx = {
    console, setTimeout, clearTimeout, Date: ShiftedDate, Math, JSON, Promise,
    document: { querySelector: () => null, querySelectorAll: () => [], getElementById: () => null, addEventListener: noop, createElement: el, body: el() },
    window: { addEventListener: noop, location: { protocol: "file:", hostname: "localhost" } },
    localStorage: { getItem: () => null, setItem: noop, removeItem: noop },
    location: { protocol: "file:", hostname: "localhost" },
    navigator: {}, fetch: async () => ({ ok: false }), toast: noop, render: noop, save: noop,
    /* functies die in latere app-scripts staan maar door sample() worden gebruikt */
    randTok: () => Math.random().toString(36).slice(2, 14) + Math.random().toString(36).slice(2, 14), uid: () => "u" + Math.random().toString(36).slice(2, 10),
  };
  vm.createContext(ctx);
  for (const f of [...APP_SCRIPTS, "tests/engine/helpers.js"]) {
    vm.runInContext(fs.readFileSync(path.join(root, f), "utf8"), ctx, { filename: f });
  }
  /* Roept een functie in de motor aan en geeft een gewone (JSON-veilige) waarde terug */
  const call = (fn, ...args) => {
    if (typeof ctx[fn] !== "function") throw new Error("Onbekende functie in de motor: " + fn);
    const r = ctx[fn](...args);
    return r === undefined ? r : JSON.parse(ctx.JSON.stringify(r));
  };
  return { call, ctx };
}

/* Engine met een testset geladen. opts.settings overschrijft instellingen. */
export function withSet(name, opts) {
  const e = engine();
  const dates = e.call("T_build", fixture(name), opts || {});
  return { ...e, dates };
}
