import { text, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its one "Name" box: the profile's full name. */
const QUESTIONS: SiteQuestion[] = [{ id: "fullName", ask: [/^name\b/i], controls: ["text"], answer: (p) => text(`${p.firstName} ${p.lastName}`) }];

/**
 * LifeNet Supplements (vitamins and supplements, Pennsylvania), on WordPress with a Forminator
 * registration form: the name, a username (the profile's), the email and a password; "Register"
 * creates the account.
 */
export default {
  kind: "signup",
  id: "lifenet-supplements-signup",
  name: "LifeNet Supplements",
  startUrl: "https://lifenetsupplements.com/register/",
  allowedDomains: ["lifenetsupplements.com"],
  category: "health",
  async fill(ctx) {
    await ctx.cdp.waitFor('input[name="password-1"]', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
