import { clickButton, fillSteps } from "../adapters/stepFiller";
import type { PrequalAdapter } from "../adapters/types";

// U.S. Bank's personal loan "Check your rate", on U.S. Bank's own onboarding platform
// (usbank.com/loans-credit-lines/personal-loans-and-lines-of-credit.html: "Check your rate
// before completing a full application to see what you may be eligible to borrow. It won't
// affect your credit score."). Open to non-clients, up to $25,000. Its start address moves on
// within onboarding.usbank.com to the check-your-rate funnel, drawn by script after a
// "Loading" screen: "Checking rates won’t affect your credit score.", with "Log in" for clients
// and "Continue as guest", which the run takes. A different product from the card pre-approval
// (us-bank.ts).
export default {
  id: "us-bank-loan",
  name: "U.S. Bank Personal Loan",
  startUrl: "https://onboarding.usbank.com/access/usbank-diy-ca2-cyr-ploan",
  allowedDomains: ["usbank.com"],
  softPullPhrases: ["won't affect your credit score", "won’t affect your credit score", "will not affect your credit score"],
  async fill(ctx) {
    await clickButton(ctx.cdp, /^continue as guest$/i, 60_000);
    await ctx.cdp.waitUntil(`!!document.querySelector("input, select, [role=combobox]")`, 60_000, "U.S. Bank's check-your-rate form");
    return fillSteps(ctx, {
      // Not "Continue to verification", which texts a code to the mobile number.
      next: /^(save (&|and) )?continue$|^next$/i,
      submit: /^(check|see|get) (my |your )?rates?$|^see (my |your )?offers?$/i,
      maxSteps: 8,
    });
  },
} satisfies PrequalAdapter;
