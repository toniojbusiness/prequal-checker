import { withPasswordRule } from "../adapters/kit/password";
import { check, leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its "Spiderbro" box is a honeypot, left as the site fills it; its terms box has no label tied to it. */
const QUESTIONS: SiteQuestion[] = [
  { id: "honeypot", ask: [/\bspiderbro\b/], controls: ["text"], answer: () => leave() },
  { id: "termsAgreement", ask: [/\btos_agree\b/], controls: ["checkbox"], answer: () => check() },
];

/**
 * DNA Painter (genetic genealogy chromosome mapping), on its own PHP site. Its register page is one
 * form: first and last name, email, a username (the profile's), a password (12 to 100 characters)
 * twice and a terms box (ticked); "Sign me up" makes the free account and emails a link to
 * activate it ("contact info@dnapainter.com" if it doesn't come), which Gmail opens in the panel.
 */
export default {
  kind: "signup",
  id: "dnapainter-signup",
  name: "DNA Painter",
  startUrl: "https://dnapainter.com/account/register",
  allowedDomains: ["dnapainter.com"],
  category: "education",
  emailed: { from: ["dnapainter.com"], link: "dnapainter.com" },
  async fill(ctx) {
    const form = 'form[action$="/account/register"]';
    await ctx.cdp.waitFor('input[name="passwordc"]', 30_000);
    const run = withPasswordRule(ctx, /^.{12,100}$/, "DNA Painter takes only passwords of 12 to 100 characters");
    // One page, so there is never a button to advance with.
    return fillSteps(run, { next: /(?!)/, submit: /^sign me up$/i, signUp: true, form, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
