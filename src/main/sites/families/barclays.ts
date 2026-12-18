import type { SiteBlocker } from "../../adapters/guards";
import { check, leave, type SiteQuestion } from "../../adapters/questions";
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
  // The email box is typed by FORM_RULES' beforePage, never by the filler (see EMAIL_HELD).
  { id: "email", ask: [/^email( \| email)*$/], controls: ["text"], answer: () => leave() },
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
 * What the form's email box (#email) holds, or null while the box isn't showing. The form shows
 * the address masked once the box is left, its first and last character before the @ kept and
 * everything between them a bullet, dots and dashes too ("j•••••••4@example.com" for
 * "jo.smith84@example.com"), and whole again while the box has the focus: so it is read with the
 * focus in it, which is then taken out again. The filler reads a box back to see what it took, and
 * a mask that covers a dot holds one character more than it counts, so it took the masked address
 * for a refusal, typed it again in other ways, and last of all typed its digits alone: an address
 * with a dot and a digit in it ended as those digits, the form flagged it ("Your email address is
 * missing a (.) period or the (@) symbol"), and Submit stayed where it was, which left these cards
 * under Needs you, to review, for every profile with such an address. So the filler leaves the box
 * alone (QUESTIONS' "email") and the address is typed here, once, and typed again only where the
 * box holds anything else.
 */
export const EMAIL_HELD = `(async () => {
  const box = document.getElementById("email");
  if (!box || box.type === "hidden" || box.getClientRects().length === 0) return null;
  box.focus();
  await new Promise(done => setTimeout(done, 300));
  const held = box.value;
  box.blur();
  return held;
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
  beforePage: async ({ cdp, log, profile }) => {
    if (await cdp.evaluate<boolean>(TICK_DELIVERY_CONSENT)) log("Ticked the electronic delivery consent");
    const held = await cdp.evaluate<string | null>(EMAIL_HELD);
    if (held !== null && held !== profile.email) {
      await cdp.fill("#email", profile.email);
      log("Typed the email, which the form shows masked once its box is left");
    }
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
