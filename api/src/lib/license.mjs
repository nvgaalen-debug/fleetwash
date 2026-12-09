// Licentie/staffel-limieten: optioneel en declaratief via de omgevingsvariabele LICENSE_LIMITS, zodat
// elke klant-omgeving (deze Azure Static Web App) een eigen maximum kan krijgen zonder codewijziging —
// bijv. LICENSE_LIMITS="workers:10" voor een Basic-abonnement met maximaal 10 medewerkers.
//
// Conventie: een limiet met sleutel "workers" telt de lengte van D.workers (de medewerkerslijst in de
// gedeelde planning, zie js/01-kern.js en functions/state.mjs). Staat de sleutel niet in LICENSE_LIMITS,
// dan geldt er geen limiet voor dat veld.
//
// Dit telt alléén velden die in de eigen planningsdata (D) staan. Planners loggen in via Azure Static
// Web Apps/Entra en staan niet in D — hoeveel planners een klant heeft, kan dit bestand dus niet tellen
// of afdwingen; dat blijft (voorlopig) handmatig bewaken via de AAD-groep/app-registratie van de klant.
//
// LICENSE_LIMITS/LICENSE_TIER worden bij elke aanroep opnieuw uit process.env gelezen (niet één keer
// bevroren bij het starten), zodat tests binnen één proces meerdere staffels (10/15/20/25 medewerkers,
// ...) na elkaar kunnen doorlopen. In productie maakt dit niets uit — een Azure Function herstart toch
// bij een wijziging van omgevingsvariabelen.

function leesLimieten() {
  return Object.fromEntries(
    (process.env.LICENSE_LIMITS || "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
      .map((paar) => {
        const [sleutel, waarde] = paar.split(":").map((s) => s.trim());
        return [sleutel, Number(waarde)];
      })
      .filter(([sleutel, waarde]) => sleutel && Number.isFinite(waarde))
  );
}

// Geeft null terug als alles binnen de limieten past, anders een lijst overschrijdingen:
// [{ sleutel, aantal, limiet }]
export function controleerLimieten(data) {
  const overschreden = [];
  for (const [sleutel, limiet] of Object.entries(leesLimieten())) {
    const veld = data?.[sleutel];
    const aantal = Array.isArray(veld) ? veld.length : 0;
    if (aantal > limiet) overschreden.push({ sleutel, aantal, limiet });
  }
  return overschreden.length ? overschreden : null;
}

// Status voor weergave in de Beheer-UI: per sleutel het huidige aantal, de limiet, en of die
// (bijna) vol is.
export function licentieStatus(data) {
  const limieten = {};
  for (const [sleutel, limiet] of Object.entries(leesLimieten())) {
    const veld = data?.[sleutel];
    const aantal = Array.isArray(veld) ? veld.length : 0;
    limieten[sleutel] = { aantal, limiet, vol: aantal >= limiet };
  }
  return { tier: process.env.LICENSE_TIER || "basic", limieten };
}
