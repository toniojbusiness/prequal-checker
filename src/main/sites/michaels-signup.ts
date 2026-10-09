import { leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * The optional mobile phone, left empty: the site's wording says it is "Required when you sign up
 * for Michaels Rewards or Michaels Text Messages", both left unticked, and a Rewards profile is
 * matched by email and phone together, so a phone the site already knows can turn the sign-up
 * into linking that Rewards profile with a code.
 */
const QUESTIONS: SiteQuestion[] = [{ id: "phone", ask: [/\bphonenumber\b/], controls: ["text"], answer: () => leave() }];

/**
 * Michaels' create-account page (/signup; its sign-in page asks for a phone number or email
 * first) is one form: first and last name, an optional mobile phone (left empty, see QUESTIONS),
 * the email, a password (6 to 20 characters with an upper- and a lower-case letter and a digit,
 * no spaces), an optional birthday as MM/DD, and a Michaels-emails box and a texts box, both left
 * as they are. "Continue" creates the account and agrees to the terms by the click itself; the
 * site then emails a link to confirm the address before the account can sign in. A known email
 * gets "This email address is already associated with an account." Its cookie notice along the
 * bottom covers nothing and is left.
 * Once it is sent, Gmail opens the emailed link in the panel (see SignupAdapter.emailed).
 */
export default {
  kind: "signup",
  id: "michaels-signup",
  name: "Michaels",
  startUrl: "https://www.michaels.com/signup",
  allowedDomains: ["michaels.com"],
  emailed: { from: ["michaels.com"], link: "michaels.com" },
  async fill(ctx) {
    const form = 'form:has(input[name="phoneNumber"])';
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^continue$/i, signUp: true, form, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
