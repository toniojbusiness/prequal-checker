import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";
import { declineCookies } from "../adapters/kit/cookieBanner";

/**
 * A free Swarovski account is a Swarovski Club membership. The sign-in page asks only for the
 * email ("Login or create new account"); a new one is sent on to the registration page
 * (/register/newcustomer/), where the run starts. That form asks for the email and a password
 * (7 or more characters with a capital letter and a digit), then an optional newsletter box left
 * as it is. "Join the Club" creates the account and, by the click itself, joins the Club and
 * accepts the General Terms and Conditions; its wording says the Club sends offers and
 * invitations. Before posting, the click runs an invisible reCAPTCHA and looks the email up among
 * in-store Club members: one found opens an overlay to link that membership, which is the user's.
 * The cookie banner ("Reject all") shows a few seconds after the page loads.
 */
export default {
  kind: "signup",
  id: "swarovski-signup",
  name: "Swarovski",
  startUrl: "https://www.swarovski.com/en-US/register/newcustomer/",
  allowedDomains: ["swarovski.com"],
  async fill(ctx) {
    const form = "form#scRegistrationFormConfig";
    await ctx.cdp.waitFor(form, 30_000);
    await declineCookies(ctx.cdp);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^join the club$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
