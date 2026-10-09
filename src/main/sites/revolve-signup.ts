import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";
import { clickIfShown } from "../adapters/kit/popups";

/** "No thanks, just let me shop", which closes the "GET 10% OFF" newsletter pop-up. */
const OFFER_CLOSE = "#ntf_just_let_shop";

/**
 * Revolve's sign-in page carries its create-account form ("SIGN UP!") beside the sign-in form:
 * email, a password twice, a "Join the REVOLVE Loyalty Program" box (free, its terms agreed to by
 * ticking it) and a "receive all of our marketing emails" box, both ticked as the page loads. The
 * loyalty box is left as it is, so the account joins the loyalty program unless the user unticks
 * it; the emails box is unticked. "Agree and Continue" creates the account and agrees to the
 * Terms of Service by the click itself. The scan is kept to that form, away from the sign-in form
 * and the footer's newsletter box. The page can carry a reCAPTCHA in the form, switched off by
 * the site for now; one that shows goes to the user. A "GET 10% OFF" newsletter pop-up covers the
 * page as it loads and is closed first.
 */
export default {
  kind: "signup",
  id: "revolve-signup",
  name: "Revolve",
  startUrl: "https://www.revolve.com/r/SignIn.jsp",
  allowedDomains: ["revolve.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor("#emailNew", 30_000);
    await clickIfShown(ctx.cdp, OFFER_CLOSE, 10_000);
    return fillSteps(ctx, {
      // One page, so there is never a button to advance with.
      next: /(?!)/,
      submit: /^agree and continue$/i,
      signUp: true,
      form: "form:has(#emailNew)",
      maxSteps: 2,
      // The pop-up can open late, after the page has been read once.
      beforePage: async ({ cdp }) => {
        await clickIfShown(cdp, OFFER_CLOSE, 1000);
      },
    });
  },
} satisfies SignupAdapter;
