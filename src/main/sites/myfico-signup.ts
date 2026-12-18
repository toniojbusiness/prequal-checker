import { handOffIfBlocked } from "../adapters/guards";
import { withPasswordRule } from "../adapters/kit/password";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * The password rule, as the form states it: "8 or more characters and include a mix of upper and
 * lowercase letters, numbers, and special characters" (its box takes 128 at most).
 */
const PASSWORD_RULE = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).{8,128}$/;

/**
 * myFICO's identity check, which follows the order: a code it texts ("Send Text", then "Submit
 * Code"), its questions on the user's credit history ("Submit Answers") or a photo ID.
 */
const IDENTITY_CHECK = "#submit_verify_otp, #submit_verify_otp_confirm, #exp-verification-questions-submit, #doc-capture-intro-verify-btn";

/** What the checkout shows once the order is placed. */
const ORDER_PLACED = "#order-confirmation, #order-success-btn";

/**
 * myFICO's Free plan (myfico.com/products/fico-score-plans, "Start Plan": a FICO Score 8 and an
 * Equifax report each month, "No credit card required"), through its "Secure Checkout":
 *
 * 1. "Create your account": the email, which becomes the user ID, and a password (see
 *    PASSWORD_RULE), ending in "Next", which registers them with myFICO (and agrees to its Terms
 *    of Use and to its offers by email, as the page says: there is no box). A test run stops on it.
 * 2. The legal name, the address, a mobile number ("you may be texted verification codes"), the
 *    date of birth and the Social Security number (a government ID, so not a simple sign-up), a
 *    "Yes, sign me up" box for its emails (unticked) and its terms box (ticked), then "Next".
 * 3. Where it shows, the order's review: its terms box and "Place Order*", which starts the free
 *    plan.
 * 4. The identity check (see IDENTITY_CHECK), which goes to the user.
 *
 * Steps 2 to 4 are read from the checkout's scripts: they show only once step 1 is sent. The page
 * runs reCAPTCHA's invisible check, with nothing to tick, behind Imperva, whose check goes to the
 * user if it shows.
 */
export default {
  kind: "signup",
  id: "myfico-signup",
  name: "myFICO (Free plan)",
  startUrl: "https://secure.myfico.com/order/start?product=1BM_FRPN_EFX_N_M",
  allowedDomains: ["myfico.com"],
  category: "finance",
  asks: ["government-id"],
  async fill(ctx) {
    const { cdp } = ctx;
    await handOffIfBlocked(ctx);
    await cdp.waitFor("#submit_prereg_form", 30_000);
    const ruled = withPasswordRule(ctx, PASSWORD_RULE, "myFICO takes only passwords of 8 or more characters with upper and lowercase letters, a number and a special character");
    // The step after "Next" keeps the page's address and ends in a "Next" of its own: its "Legal name" heading tells it.
    const registered = await fillSteps(ruled, { next: /(?!)/, submit: /^next$/i, signUp: true, madeText: /\blegal name\b/i, maxSteps: 2 });
    if (registered !== "submitted") return registered;
    const placed = await fillSteps(ruled, {
      next: /^next$/i,
      submit: /^place order\*?$/i,
      signUp: true,
      blockers: [{ selector: IDENTITY_CHECK, what: "its identity check (a code it texts you, its questions on your credit history, or a photo ID)" }],
      maxSteps: 6,
    });
    // The free plan can skip the review: the order is then placed by step 2's "Next".
    if (placed === "unrecognized-page" && (await cdp.evaluate<boolean>(`!!document.querySelector(${JSON.stringify(ORDER_PLACED)})`))) return "submitted";
    return placed;
  },
} satisfies SignupAdapter;
