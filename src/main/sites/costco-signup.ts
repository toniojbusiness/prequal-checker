import { DEEP } from "../cdp";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";
import { clickLink } from "../adapters/kit/links";

/** Page-side: whether the box for the emailed verification code is showing. */
const CODE_BOX = `(() => {
  ${DEEP}
  return deepAll("input").some(el => el.getClientRects().length > 0 && el.type !== "hidden"
    && (el.autocomplete === "one-time-code" || /verification.?code/i.test(el.id + " " + el.name)));
})()`;

/**
 * A free Costco.com account needs no membership: the sign-in page (Costco's Azure AD B2C at
 * signin.costco.com) offers "Need an account? Create Account" beside "Not a Costco member? Join
 * Today!", which sells the membership and is never followed. Create Account opens "Verify Your
 * Email": the email, then "Send Verification Code", which emails the user a code. While the
 * code is on its way the page shows nothing to fill, so the run waits for the code box and hands
 * it to the user (the guard does, as for any code), or Gmail types it from the email and clicks
 * Azure AD B2C's "Verify code" (see SignupAdapter.emailed). The rest of the form, ending in "Create
 * Account", follows the code.
 */
export default {
  kind: "signup",
  id: "costco-signup",
  name: "Costco",
  startUrl: "https://www.costco.com/LogonForm",
  allowedDomains: ["costco.com"],
  testRunSideEffect: "emails you a verification code",
  emailed: { from: ["costco.com"], confirm: /^verify code$/i },
  async fill(ctx) {
    await clickLink(ctx.cdp, /^create account$/i);
    const rules = { submit: /^create account$/i, signUp: true, maxSteps: 4 } as const;
    const outcome = await fillSteps(ctx, { ...rules, next: /^send verification code$/i });
    if (outcome !== "unrecognized-page") return outcome;
    await ctx.cdp.waitUntil(CODE_BOX, 30_000, "the box for Costco's emailed code");
    // The code is sent: Send Verification Code is never clicked again (the page offers "Send New Code").
    return fillSteps(ctx, { ...rules, next: /(?!)/ });
  },
} satisfies SignupAdapter;
