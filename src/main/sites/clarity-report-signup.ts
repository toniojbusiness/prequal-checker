import { clickButtonIfShown } from "../adapters/kit/popups";
import { clickButton, fillSteps } from "../adapters/stepFiller";
import { text, type SiteQuestion } from "../adapters/questions";
import { waitForBox } from "../adapters/kit/signupSteps";
import type { SignupAdapter } from "../adapters/types";

/** "Street Address 2" (`street2`) is the address's second line, which the global questions take for its first. */
const QUESTIONS: SiteQuestion[] = [{ id: "addressLine2", ask: [/^street address 2\b/, /\bstreet2\b/], controls: ["text"], answer: (p) => text(p.addressLine2) }];

/**
 * Clarity Services (Experian's alternative credit bureau) shows anyone their own Clarity Credit
 * Report free, with no account: "Access your Clarity Credit Report" asks the name, SSN, birth
 * date, email and address on one page (a government ID, so not a simple sign-up); "Submit" sends
 * it to Clarity's identity check (`/idv`), and whatever it asks after that goes to the user. Asking
 * for your own report is not a credit inquiry. The page carries reCAPTCHA's invisible check,
 * nothing to tick.
 */
export default {
  kind: "signup",
  id: "clarity-report-signup",
  name: "Clarity Services (Experian) Credit Report",
  startUrl: "https://consumers.clarityservices.com/reports",
  allowedDomains: ["clarityservices.com"],
  category: "finance",
  asks: ["government-id"],
  async fill(ctx) {
    // Its cookie notice offers only "GOT IT!".
    await clickButtonIfShown(ctx.cdp, /^got it!?$/i, 3000);
    await clickButton(ctx.cdp, /^access your clarity credit report$/i);
    await waitForBox(ctx, /first/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^submit$/i, signUp: true, questions: QUESTIONS, maxSteps: 4 });
  },
} satisfies SignupAdapter;
