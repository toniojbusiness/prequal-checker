import { clickButtonIfShown } from "../adapters/kit/popups";
import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Teleflora's free account: "Create New Account" asks email, password twice (7 or more, letters
 * and digits), first and last name and phone, with its emails box left unticked. "Create a new
 * Account" makes it. Its cookie dialog is answered "Reject Optional".
 */
export default {
  kind: "signup",
  id: "teleflora-signup",
  name: "Teleflora",
  startUrl: "https://www.teleflora.com/account/signup.jsp",
  allowedDomains: ["teleflora.com"],
  category: "retail-home",
  async fill(ctx) {
    await clickButtonIfShown(ctx.cdp, /^reject optional$/i, 8_000);
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /create a new account/i, signUp: true, form: 'form:has(input[type="password"])', maxSteps: 2 });
  },
} satisfies SignupAdapter;
