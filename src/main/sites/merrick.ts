import { clickButton, fillSteps } from "../adapters/stepFiller";
import type { PrequalAdapter } from "../adapters/types";

// Merrick Bank's own site has no prequalification for a card it issues: its Everpath cards
// take only a mailed offer ("Respond to offer", mailoffer.merrickbank.com, by Acceptance
// Certificate Number) and its Secured card only a full application. Its Ollo cards, listed
// on merrickbank.com/credit-card and issued by Merrick Bank, have the soft-pull check: Ollo's
// "Check if You're Pre-qualified" (ollocard.com/credit-cards/pre-qualify, "No impact to your
// credit score", "Checking won’t affect your credit score"). Its "Check my offer" goes through
// Ollo's link domain applyforollo.com/HPO000D01 (a plain redirect) and apply.ollocard.com/ck to
// apply.ollocard.com/Application/Verify with campaign parameters (without them the page goes
// to offer-not-available): "Check if You're Pre-Approved", one page of name, address, city,
// State dropdown and ZIP, ending at "Check for Pre-Approval" ("you authorize us to obtain
// information from your credit report through a soft inquiry ... This will not affect your
// credit score"), which the run never clicks. Nothing is texted or emailed on the way.
export default {
  id: "merrick",
  name: "Merrick Bank (Ollo)",
  startUrl: "https://www.ollocard.com/credit-cards/pre-qualify/",
  // applyforollo.com only redirects "Check my offer" to apply.ollocard.com.
  allowedDomains: ["ollocard.com", "applyforollo.com"],
  // The start page's wording, with a curly apostrophe.
  softPullPhrases: ["no impact to your credit score", "checking won’t affect your credit score", "checking won't affect your credit score"],
  async fill(ctx) {
    await clickButton(ctx.cdp, /^check my offer$/i);
    await ctx.cdp.waitUntil(`location.hostname === "apply.ollocard.com" && location.pathname.startsWith("/Application/Verify")`, 30_000, "Ollo's pre-approval form");
    return fillSteps(ctx, {
      // One page, so there is never a button to advance with.
      next: /(?!)/,
      submit: /^check for pre-?approval$/i,
      maxSteps: 2,
    });
  },
} satisfies PrequalAdapter;
