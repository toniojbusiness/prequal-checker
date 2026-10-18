import { choice, leave, text, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Its first phone's type (Home or Cell) is Cell, its optional second phone is left empty, and its
 * required "Referred By" is answered "Internet".
 */
const QUESTIONS: SiteQuestion[] = [
  { id: "phoneType", ask: [/\buphonetype1\b/], controls: ["select"], answer: () => choice(/^cell$/i) },
  { id: "secondPhone", ask: [/^phone 2\b/, /\buphonenumber2\b/, /\buphonetype2\b/], controls: ["text", "select"], answer: () => leave() },
  { id: "referredBy", ask: [/^referred by\b/], controls: ["text"], answer: () => text("Internet") },
];

/**
 * Entree Kitchen (prepared meals and meal prep, Illinois), on its own site: its sign-up page asks
 * the email, the password twice, the name, the address and a phone with its type (no code is
 * texted), a required "Referred By" and a required terms box, which is ticked, with an emails box,
 * unticked if the site ticks it; "Register" makes the account.
 */
export default {
  kind: "signup",
  id: "entree-kitchen-signup",
  name: "Entree Kitchen",
  startUrl: "https://entreekitchen.com/signup/",
  allowedDomains: ["entreekitchen.com"],
  category: "retail-food",
  async fill(ctx) {
    const form = 'form:has(input#uPassword2)';
    await ctx.cdp.waitFor(`${form} input#uPassword2`, 30_000);
    // Its loading cover (div.se-pre-con) lies over the form until the page has loaded.
    await ctx.cdp.waitUntil(`[...document.querySelectorAll(".se-pre-con")].every(el => !el.getClientRects().length || getComputedStyle(el).display === "none" || getComputedStyle(el).visibility === "hidden")`, 30_000, "its loading cover to go");
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
