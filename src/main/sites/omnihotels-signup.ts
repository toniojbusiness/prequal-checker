import { handOffIfBlocked } from "../adapters/guards";
import { declineCookies } from "../adapters/kit/cookieBanner";
import { withPasswordRule } from "../adapters/kit/password";
import { clickButtonIfShown } from "../adapters/kit/popups";
import { check, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** The form's password checklist: 8 to 20 characters with an uppercase and a lowercase letter and a number. */
const PASSWORD_RULE = /^(?=.*[A-Z])(?=.*[a-z])(?=.*[0-9]).{8,20}$/;

/** The address box is a Google Places lookup; this button swaps it for plain address boxes. */
const ADD_ADDRESS_MANUALLY = /^\+ add address manually$/i;

const QUESTIONS: SiteQuestion[] = [
  // "By checking this box, I confirm that I have read and agreed to the Select Guest Terms &
  // Conditions, Website Terms & Conditions, and read and acknowledged Omni's Privacy Policy."
  { id: "termsAgreement", ask: [/\bi have read and agreed to the select guest terms\b/], controls: ["checkbox"], answer: () => check() },
];

/**
 * Omni Select Guest's "Join The Select Guest Loyalty Program" page (bookings.omnihotels.com) is
 * one form: first and last name, email, a password (see PASSWORD_RULE), a required mobile phone
 * with its calling code, an address, the required terms box (see QUESTIONS), and optional
 * "promotional messages" boxes for email and texts, left as they are (a phone number doesn't
 * make the texts box required; the site unticks and disables both for some states). The address
 * box is a Google Places lookup that fills the real address boxes only from a picked suggestion,
 * so "+ Add Address Manually" is clicked first for plain address 1 and 2, city, state, ZIP and
 * country boxes (state and ZIP are required for the US). "JOIN FOR FREE" posts the form and
 * creates the account; what follows it hasn't been seen. The form carries an empty
 * `p3-recaptcha` attribute but loads no CAPTCHA. Cloudflare's challenge page showed on 7 of 7
 * loads and cleared by itself each time once the page was loaded again; OneTrust's cookie banner
 * covers the form until it is answered, so it is declined.
 */
export default {
  kind: "signup",
  id: "omnihotels-signup",
  name: "Omni Select Guest",
  startUrl: "https://bookings.omnihotels.com/loyalty/signup",
  allowedDomains: ["omnihotels.com"],
  async fill(ctx) {
    await handOffIfBlocked(ctx);
    await declineCookies(ctx.cdp, { oneTrust: true });
    const run = withPasswordRule(ctx, PASSWORD_RULE, "Omni takes only passwords of 8 to 20 characters with an uppercase and a lowercase letter and a number");
    // One page: "JOIN FOR FREE" creates the account.
    return fillSteps(run, {
      next: /(?!)/,
      submit: /^join for free$/i,
      signUp: true,
      questions: QUESTIONS,
      maxSteps: 2,
      beforePage: async ({ cdp }, scan) => {
        if (scan.buttons.some((b) => ADD_ADDRESS_MANUALLY.test(b.text))) await clickButtonIfShown(cdp, ADD_ADDRESS_MANUALLY, 2000);
      },
    });
  },
} satisfies SignupAdapter;
