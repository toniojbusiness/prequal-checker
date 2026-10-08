import { clickButton, fillSteps } from "../adapters/stepFiller";
import type { PrequalAdapter } from "../adapters/types";

// U.S. Bank's card pages offer "See if I'm pre-approved" ("See if you're pre-approved without
// affecting your credit") next to "Apply". It opens the card's application at
// onboarding.usbank.com in its pre-approval mode, which first offers to prefill from the mobile
// number and a text message; "Apply manually" skips that. Then two pages: name, contact, date of
// birth, SSN and home address ("Save & continue"), and "Just a bit more info" (housing payment,
// citizenship, income and its source, occupation, balance transfer), ending at "See if you're
// pre-approved".
export default {
  id: "us-bank",
  name: "U.S. Bank",
  startUrl: "https://www.usbank.com/credit-cards/cash-plus-visa-signature-credit-card.html",
  allowedDomains: ["usbank.com"],
  softPullPhrases: ["pre-approved without affecting your credit"],
  async fill(ctx) {
    await clickButton(ctx.cdp, /^see if i['’]m pre-?approved$/i);
    await clickButton(ctx.cdp, /^apply manually$/i, 30_000);
    // The form can take a moment to replace the prefill page. Read too early, the prefill's
    // "Mobile number" (named phoneNumber, like the form's) counts as seen and the form's is skipped.
    await ctx.cdp.waitUntil(`!/\\/prove$/.test(location.pathname) && !document.querySelector('input[name="ssn"]')`, 30_000, "U.S. Bank's application form");
    return fillSteps(ctx, {
      // Not "Continue to verification", which texts a code to the mobile number.
      next: /^(save (&|and) )?continue$|^next$/i,
      submit: /^see if you['’]re pre-?approved$/i,
      maxSteps: 6, // two pages today
    });
  },
} satisfies PrequalAdapter;
