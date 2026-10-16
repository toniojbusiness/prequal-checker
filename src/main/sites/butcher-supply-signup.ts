import { leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its off-screen "Website" box, a trap for bots: left empty. */
const QUESTIONS: SiteQuestion[] = [{ id: "honeypot", ask: [/^website\b/i], controls: ["text"], answer: () => leave() }];

/**
 * Southern Indiana Butcher & BBQ Supply (butcher, sausage-making and BBQ supplies, Indiana), on
 * its own site: its register page asks the first and last name, the email and the password twice,
 * beside a newsletter box (unticked) and an off-screen "Website" box for bots, left empty; "Create
 * account" creates the account.
 */
export default {
  kind: "signup",
  id: "butcher-supply-signup",
  name: "Southern Indiana Butcher & BBQ Supply",
  startUrl: "https://butchersupply.net/register",
  allowedDomains: ["butchersupply.net"],
  category: "retail-food",
  async fill(ctx) {
    await ctx.cdp.waitFor('input[name="password_confirmation"]', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
