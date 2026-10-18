import { leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its optional salutation is left as it is. */
const QUESTIONS: SiteQuestion[] = [{ id: "salutation", ask: [/^salutation\b/, /\bcust_sal\b/], controls: ["select"], answer: () => leave() }];

/**
 * Schiller's Sewing Circle (sewing machines, vacuums and fabrics, Willimantic, Connecticut), on
 * Miva: its account page asks the name, the address, a primary and a mobile phone (no code is
 * texted), the email twice and the password twice; "Create My Account" makes the account. The
 * header's log-in drop-down is a form of its own, never filled.
 */
export default {
  kind: "signup",
  id: "schillers-signup",
  name: "Schiller's Sewing Circle",
  startUrl: "https://www.schillersontheweb.com/account_create.htm",
  allowedDomains: ["schillersontheweb.com"],
  category: "retail-hobbies",
  async fill(ctx) {
    const form = 'form.needs-validation:has(input[name="cust_email_conf"])';
    await ctx.cdp.waitFor(`${form} input[name="cust_password_conf"]`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create my account$/i, signUp: true, form, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
