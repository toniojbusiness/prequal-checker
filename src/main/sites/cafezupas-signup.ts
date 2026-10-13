import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Café Zupas' free account: first and last name, email, password twice (8 or more, upper and lower
 * case, a number and a symbol) and birthday, its optional phone and favorite cafe as they are and
 * its two text boxes left unticked. "Create My Account" makes it.
 */
export default {
  kind: "signup",
  id: "cafezupas-signup",
  name: "Café Zupas",
  startUrl: "https://cafezupas.com/createAccount",
  allowedDomains: ["cafezupas.com"],
  category: "dining",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^create my account$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
