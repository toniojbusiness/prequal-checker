import type { SiteBlocker } from "../../adapters/guards";
import { check, type SiteQuestion } from "../../adapters/questions";
import { clickButton, fillSteps, type StepRules } from "../../adapters/stepFiller";
import type { PrequalAdapter } from "../../adapters/types";
import { declineCookies } from "../../adapters/kit/cookieBanner";

/** Barclays hosts the pre-qualification form in a same-origin iframe sized to its content. */
const FORM_FRAME = /^https:\/\/cards\.barclaycardus\.com\/credit-card\//;

/**
 * The box beside Submit, labelled only "Credit inquiry authorization checkbox", authorizes the soft
 * inquiry ("I understand that this will not affect my credit score."), and Submit does nothing
 * until it is ticked: the global creditReportConsent, which ticks it only where the profile agrees.
 */
export const QUESTIONS: SiteQuestion[] = [
  { id: "creditReportConsent", ask: [/^credit inquiry authori[sz]ation\b/i], controls: ["checkbox"], answer: (p) => (p.agreeToTerms === "yes" ? check() : null) },
  // Some cards' pages (Breeze Easy, from 2026-11) label the electronic delivery box below with its
  // own paragraph: ticked as the global paperless question ticks an electronic delivery box. And by
  // its id wherever it shows, labelled or not: the form can fold its section away and open it again
  // as the credit box is ticked, after TICK_DELIVERY_CONSENT ran, so it is ticked again as the page
  // is filled, before Submit.
  {
    id: "paperless",
    ask: [/\bagree to receive any required notices or disclosures\b.*\belectronically\b/i, /\bprequalelectronicdeliveryconsent\b/i],
    controls: ["checkbox"],
    answer: () => check(),
  },
];

/**
 * Beside it, an unlabelled box (preQualElectronicDeliveryConsent) under "By selecting "Submit," I
 * agree to receive any required notices or disclosures related to this pre-qualification request
 * electronically": Submit does nothing until it too is ticked, as the global paperless question
 * ticks an electronic delivery box. No question can know it while it is out of sight, so it is
 * ticked here, with its own click(), when it is there unticked, also while its "Electronic delivery
 * consent" section is folded away: the older layout of the form keeps it folded (display: none)
 * until something opens it, and Submit then refuses with its error under the folded box, nothing
 * on screen: what most likely ended 15 of these cards with "The site didn't move on from Submit" in
 * one profile's run of 2026-11-12, on a catalog that ticked it only when it showed. Says whether it
 * ticked it.
 */
export const TICK_DELIVERY_CONSENT = `(() => {
  const box = document.getElementById("preQualElectronicDeliveryConsent");
  if (!box || box.type !== "checkbox" || box.checked || box.disabled) return false;
  box.click();
  return box.checked;
})()`;

/**
 * Akamai's challenge, which the form can raise over itself once Submit is clicked: its frame
 * (#sec-cpt-if) is put into the form's hidden overlay (#sec-overlay, there from the start, empty)
 * and the overlay shown, and the form's own script then watches for it for a minute. The form
 * stays where it was under it, so a run read it as "The site didn't move on from Submit" and left
 * the card under Needs you, to review, with nothing to say why. It is named as the engine names a
 * check of the browser that can clear itself, so a run waits for it as it does for those, goes on
 * to the result if it clears, and hands it to the user as a bot check if it stays.
 */
const BLOCKERS: SiteBlocker[] = [{ selector: "#sec-cpt-if", what: "a check of your browser" }];

/** How the form, one page ending in Submit, is filled once it shows. */
export const FORM_RULES: StepRules = {
  // One page, so there is never a button to advance with.
  next: /(?!)/,
  submit: /^submit$/i,
  questions: QUESTIONS,
  blockers: BLOCKERS,
  maxSteps: 2,
  beforePage: async ({ cdp, log }) => {
    if (await cdp.evaluate<boolean>(TICK_DELIVERY_CONSENT)) log("Ticked the electronic delivery consent");
  },
};

/**
 * Barclays' co-brand cards share one storefront pre-qualification, one page per card
 * (cards.barclaycardus.com/banking/credit-card/<brand>/bcus_storefront/prequal/<id>), each
 * reading "See if you pre-qualify in seconds with no impact to your credit score". It first offers
 * to prefill from the last 4 of the SSN and a text message; entering the details by hand instead
 * shows the whole form on one page, ending in Submit. `path` is the page's address after
 * /banking/credit-card/, its query included.
 */
export function barclaysPrequal(id: string, name: string, path: string): PrequalAdapter {
  return {
    id,
    name,
    startUrl: `https://cards.barclaycardus.com/banking/credit-card/${path}`,
    allowedDomains: ["barclaycardus.com"],
    softPullPhrases: ["no impact to your credit score"],
    async fill(ctx) {
      // The cookie banner covers the form's buttons on short pages.
      await declineCookies(ctx.cdp, { reject: /^reject all$/i, timeoutMs: 5000 });
      const form = { ...ctx, cdp: ctx.cdp.inFrame(FORM_FRAME) };
      await clickButton(form.cdp, /^enter info manually$/i);
      return fillSteps(form, FORM_RULES);
    },
  };
}
