import { text, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its "Display Name Publicly As", which it requires though nothing marks it so: the profile's full name. */
const QUESTIONS: SiteQuestion[] = [{ id: "fullName", ask: [/\bdisplay name publicly as\b/], controls: ["text"], answer: (p) => text(`${p.firstName} ${p.lastName}`) }];

/**
 * Aprovecho Research Center (sustainability and clean-cookstove research nonprofit, Oregon), on
 * WordPress. Its registration form asks a username (the profile's), the email, first and last name
 * and a "Display Name Publicly As" (the full name); "Register" makes the free account and emails a
 * link to set the password, which Gmail opens in the panel. A hidden box its anti-spam script fills
 * in the page is left to that script.
 */
export default {
  kind: "signup",
  id: "aprovecho-signup",
  name: "Aprovecho Research Center",
  startUrl: "https://aprovecho.org/wp-login.php?action=register",
  allowedDomains: ["aprovecho.org"],
  category: "education",
  emailed: { from: ["aprovecho.org"], link: "aprovecho.org", setPassword: /^(save|set|reset|submit)( (the |new )?password)?$/i },
  async fill(ctx) {
    const form = "form#registerform";
    await ctx.cdp.waitFor(`${form} input#user_email`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
