import { leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its hidden `mepr_no_val` box, a trap for bots, and the optional second address line: left empty. */
const QUESTIONS: SiteQuestion[] = [
  { id: "honeypot", ask: [/\bmepr_no_val\b/i], controls: ["text"], answer: () => leave() },
  { id: "addressLine2", ask: [/\baddress line 2\b/i], controls: ["text"], answer: () => leave() },
];

/**
 * Gwell (a nutrition, wellness and healthcare-advocacy community), on WordPress with MemberPress:
 * its free "Sprout" membership ($0.00, no payment step) asks the name, the address, a phone, a
 * username (the profile's), the email and the password twice, beside a recipes box (unticked);
 * "Join Free" creates the account.
 */
export default {
  kind: "signup",
  id: "gwell-signup",
  name: "Gwell",
  startUrl: "https://eatgwell.com/register/sprout/",
  allowedDomains: ["eatgwell.com"],
  category: "health",
  async fill(ctx) {
    await ctx.cdp.waitFor('input[name="mepr_user_password_confirm"]', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^join free$/i, signUp: true, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
