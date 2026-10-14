import { clickButtonIfShown } from "../adapters/kit/popups";
import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Data Golf's free account (golf statistics and models; subscriptions are optional): a username,
 * email and password twice. "Sign Up" makes it. Its cookie note is answered "Got it!".
 */
export default {
  kind: "signup",
  id: "datagolf-signup",
  name: "Data Golf",
  startUrl: "https://datagolf.com/register",
  allowedDomains: ["datagolf.com"],
  category: "entertainment",
  async fill(ctx) {
    await clickButtonIfShown(ctx.cdp, /^got it!?$/i, 6_000);
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, form: 'form:has(input[type="password"])', existingAccount: /\bthat email is taken\b/i, maxSteps: 2 });
  },
} satisfies SignupAdapter;
