import { closeOfferPopup } from "../adapters/kit/overlays";
import { withPasswordRule } from "../adapters/kit/password";
import { leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { AdapterContext, SignupAdapter } from "../adapters/types";

/**
 * The marketing-texts box, left as it is: its label ends in the asterisk of its fine print
 * ("...via text message (SMS)*"), which would otherwise read as required.
 */
const QUESTIONS: SiteQuestion[] = [
  { id: "marketingConsent", ask: [/offers and rewards via text message/], controls: ["checkbox"], answer: () => leave() },
];

const FORM = "#guest-customer";

/** The site's password rule ("Password must be minimum 10 characters"). */
const PASSWORD_RULE = /^.{10,}$/;

/** Page-side: where the email step led, once the site has answered: its second step, or the email is known. */
const AFTER_EMAIL = `(() => {
  const shown = sel => [...document.querySelectorAll(sel)].some(el => el.getClientRects().length > 0);
  if (shown("${FORM} #registration-form-fname")) return "new";
  if (shown("${FORM} .already-registered")) return "known";
  return "";
})()`;

/**
 * Sends the join form's email step: the email, then its "Join Now", which only looks the email up
 * (Account-CheckEmail, with an invisible reCAPTCHA score). The form's create button reads the same
 * ("Join now"), so this step can't be fillSteps' `next`: on the second step it would click create.
 */
async function sendEmailStep(ctx: AdapterContext): Promise<"new" | "known"> {
  const { cdp } = ctx;
  await cdp.fill(`${FORM} #registration-form-email`, ctx.profile.email);
  await cdp.click(`${FORM} .js-account-continue-step`);
  const deadline = Date.now() + 30_000;
  for (;;) {
    const next = await cdp.evaluate<string>(AFTER_EMAIL);
    if (next === "new" || next === "known") return next;
    if (Date.now() > deadline) {
      await ctx.handOff("The site didn't move on from its email step. Go on to its join form in the panel, then click Continue in the sidebar.");
      return "new";
    }
    await cdp.sleep(500);
  }
}

/**
 * World Market's account is a World Market Rewards membership, free. Its sign-in page has a
 * "Join" tab, whose form starts with the email alone; "Join Now" looks it up. A known email gets
 * "Already have a password? Sign in" beside it. A new one gets the second step: first and last
 * name, a password (at least 10 characters), the "10-digit Member ID", which the site suggests
 * be the mobile number and fills in itself for a shopper it knows from a store, a ZIP code, a
 * Mobile Phone Number box the page always requires, a marketing-texts box (left as it is, see
 * QUESTIONS) and a required terms box. An emails box comes ticked and is left as it is, so the
 * account signs up for World Market's offer emails unless the user unticks it. "Join now"
 * creates the account. The site's own "Already created account via text message (SMS)?" form
 * sits in another tab and is never touched. Attentive's text-offers pop-up covers the page a
 * few seconds in, on every load seen.
 */
export default {
  kind: "signup",
  id: "worldmarket-signup",
  name: "World Market",
  startUrl: "https://www.worldmarket.com/login",
  allowedDomains: ["worldmarket.com"],
  async fill(ctx) {
    const { cdp } = ctx;
    await cdp.waitFor("#register-tab", 30_000);
    await closeOfferPopup(ctx);
    await cdp.click("#register-tab");
    await cdp.waitFor(`${FORM} #registration-form-email`, 10_000);
    if ((await sendEmailStep(ctx)) === "known") {
      ctx.log("The site already has an account for this email, so there is nothing to create");
      return "existing-account";
    }
    // Another saved password would be refused, so the user picks one for this site.
    const run = withPasswordRule(ctx, PASSWORD_RULE, "World Market takes only passwords of at least 10 characters");
    // The second step only; the email step's button is hidden by now.
    return fillSteps(run, { next: /(?!)/, submit: /^join now$/i, signUp: true, form: FORM, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
