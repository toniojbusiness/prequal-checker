import { declineCookies } from "../adapters/kit/cookieBanner";
import { withPasswordRule } from "../adapters/kit/password";
import { check, leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Its terms label points at a box id that isn't there, so the box is known by its name; the
 * optional birthday, anniversary, username, card and referrer boxes are left empty.
 */
const QUESTIONS: SiteQuestion[] = [
  { id: "termsAgreement", ask: [/\bagreedtoterms\b/], controls: ["checkbox"], answer: () => check() },
  { id: "perksOptional", ask: [/\b(birthday|anniversary|username|cardcode|referredby)\b/], controls: ["text"], answer: () => leave() },
];

/**
 * Pinot's Palette (paint-and-sip art classes), on its own site. Its Pinot Perks rewards sign-up is
 * one form: first and last name, email, a password (at least 6 characters), optional birthday,
 * username, anniversary, card number and referrer (left empty) and a terms box (ticked); "Create an
 * Account" makes the free rewards account. Its cookie notice is answered "Decline".
 */
export default {
  kind: "signup",
  id: "pinotspalette-signup",
  name: "Pinot's Palette",
  startUrl: "https://www.pinotspalette.com/pinot-perks/signup",
  allowedDomains: ["pinotspalette.com"],
  category: "entertainment",
  async fill(ctx) {
    const form = 'form.signup[action="/pinot-perks/signup"]';
    await ctx.cdp.waitFor(`${form} input#Password`, 30_000);
    await declineCookies(ctx.cdp, { reject: /^decline$/i });
    const run = withPasswordRule(ctx, /^.{6,}$/, "Pinot's Palette takes only passwords of 6 or more characters");
    // One page, so there is never a button to advance with.
    return fillSteps(run, { next: /(?!)/, submit: /^create an account$/i, signUp: true, form, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
