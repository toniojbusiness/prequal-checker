import { declineCookies } from "../adapters/kit/cookieBanner";
import { clickButtonIfShown, closeKlaviyoPopup } from "../adapters/kit/popups";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Stanley Steemer (the carpet and home cleaning chain), on its own Sitefinity site:
 * /create-an-account holds a sign-in form and the create form (first and last name, email,
 * phone, an optional alternate phone, ZIP, city, state, address, the password twice), with an
 * email-offers box left unticked and a privacy-policy box, ticked. "Create Account" creates the
 * account; no cleaning is booked. Its cookie banner is answered "Continue Without Accepting", and
 * its "Sign Up for Deals On Future Cleanings!" pop-up (texts and emails) is closed, never filled.
 */
export default {
  kind: "signup",
  id: "stanleysteemer-signup",
  name: "Stanley Steemer",
  startUrl: "https://www.stanleysteemer.com/create-an-account",
  allowedDomains: ["stanleysteemer.com"],
  category: "services",
  async fill(ctx) {
    const form = "form#logOnForm, form:has(input[name='ConfirmPassword'])";
    await ctx.cdp.waitFor(form, 30_000);
    await declineCookies(ctx.cdp, { reject: /^continue without accepting$/i, timeoutMs: 6000 });
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, {
      next: /(?!)/,
      submit: /^create account$/i,
      signUp: true,
      form,
      maxSteps: 2,
      // The deals pop-up opens a few seconds in, and again on a later step.
      beforePage: async () => {
        if (!(await closeKlaviyoPopup(ctx, 4000))) await clickButtonIfShown(ctx.cdp, /^(close|×|✕|x)$/i, 2000);
      },
    });
  },
} satisfies SignupAdapter;
