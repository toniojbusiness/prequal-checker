import { leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its phone is optional and left empty, so nothing is ever texted. */
const QUESTIONS: SiteQuestion[] = [{ id: "phone", ask: [/\buser\[phone\]/, /\buser_phone\b/, /^phone\b/], controls: ["text"], answer: () => leave() }];

/**
 * Peek (activity and tour bookings), its free account: /users/register asks first and last name,
 * an optional phone (left empty, so nothing is texted), the email and a password; "Create an
 * account" creates the account.
 */
export default {
  kind: "signup",
  id: "peek-signup",
  name: "Peek",
  startUrl: "https://www.peek.com/users/register",
  allowedDomains: ["peek.com"],
  category: "travel",
  async fill(ctx) {
    const form = "form#registration_form";
    await ctx.cdp.waitFor(`${form} #user_password`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create an account$/i, signUp: true, form, maxSteps: 2, questions: QUESTIONS });
  },
} satisfies SignupAdapter;
