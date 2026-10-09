import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";
import { clickLink } from "../adapters/kit/links";

/** The create-account form; the page has no other, but the header search and chat boxes sit outside it. */
const FORM = 'form:has(input[name="EmailAddress"])';

/**
 * Dell's home page header links "Create Account" through its sign-in service to
 * /di/idp/dwa/register ("Create Your Account"): first and last name, email and a password of at
 * least 8 characters with an upper case letter, a lower case letter and a number, then two
 * unticked boxes, "Yes, I would like Dell to send me email communications." and one that also
 * enrolls the account in the Dell Rewards program, both left as they are, ending in "Create
 * Account". The register page needs the sign-in service's session, so the run starts on the home
 * page. No CAPTCHA showed while mapping. Seen in a real run: "Create Account" leads to "Email
 * Verification", six boxes for a code Dell emails, and "Verify"; Gmail types the code (see
 * SignupAdapter.emailed).
 */
export default {
  kind: "signup",
  id: "dell-signup",
  name: "Dell",
  startUrl: "https://www.dell.com/en-us",
  allowedDomains: ["dell.com"],
  emailed: { from: ["dell.com"], confirm: /^verify$/i },
  async fill(ctx) {
    await clickLink(ctx.cdp, /^create account$/i, 30_000);
    await ctx.cdp.waitFor(`${FORM} input[name="FirstName"]`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form: FORM, maxSteps: 2 });
  },
} satisfies SignupAdapter;
