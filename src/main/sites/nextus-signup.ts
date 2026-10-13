import { withPasswordRule } from "../adapters/kit/password";
import { clickButtonIfShown } from "../adapters/kit/popups";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its password rule as its form gives it: 6 to 25 letters and numbers. */
const PASSWORD_RULE = /^[A-Za-z0-9]{6,25}$/;

/** NEXT (fashion and home), on its own US store: its sign-up page asks a title, the name, email, a password and a contact phone, then the address, typed in after "Enter Address Manually"; "Register" creates the account. */
export default {
  kind: "signup",
  id: "nextus-signup",
  name: "NEXT US",
  startUrl: "https://account.next.us/en/CustomerRegistration",
  allowedDomains: ["next.us"],
  category: "retail-apparel",
  async fill(ctx) {
    const form = 'form:has(input[type="password"])';
    await ctx.cdp.waitFor(form, 30_000);
    await clickButtonIfShown(ctx.cdp, /^enter address manually$/i, 8000);
    // One page, so there is never a button to advance with.
    return fillSteps(withPasswordRule(ctx, PASSWORD_RULE, "NEXT takes only passwords of 6 to 25 letters and numbers"), { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
