import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * The Idaho Potato Commission's free account (its recipes site; an Idaho state agency): name,
 * email and password twice. "Register" makes it.
 */
export default {
  kind: "signup",
  id: "idahopotato-signup",
  name: "Idaho Potato Commission",
  startUrl: "https://www.idahopotato.com/register",
  allowedDomains: ["idahopotato.com"],
  category: "entertainment",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form: 'form:has(input[type="password"])', maxSteps: 2 });
  },
} satisfies SignupAdapter;
