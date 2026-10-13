import { choice, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Lightspeed eCom's customer type, where its register form asks it: a private customer, not a business. */
const QUESTIONS: SiteQuestion[] = [{ id: "customerType", ask: [/\bcustomer type\b/], controls: ["select", "radio"], answer: () => choice(/^private$/i) }];

/** ToyJoy (toys), on Lightspeed eCom: its register page asks the name, email, phone, address and password twice; "Register" creates the account. */
export default {
  kind: "signup",
  id: "toyjoy-signup",
  name: "ToyJoy",
  startUrl: "https://www.toyjoy.com/account/register/",
  allowedDomains: ["toyjoy.com"],
  category: "retail-kids",
  async fill(ctx) {
    const form = 'form:has(input[type="password"])';
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^(register|create( an)? account)$/i, signUp: true, form, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
