import { fillApplication } from "../adapters/kit/application";
import { clickButtonIfShown } from "../adapters/kit/popups";
import type { HardPullAdapter } from "../adapters/types";

/**
 * The U.S. Bank Cash+ Visa Signature card's application
 * (usbank.com/credit-cards/cash-plus-visa-signature-credit-card.html, "Apply now"), on
 * onboarding.usbank.com. It opens on an offer to prefill it with Prove, which texts the phone to
 * verify it: the run clicks "Apply manually" instead, so nothing is texted, and fills the
 * application itself. Filled up to the step that may send it, for the user to review and submit;
 * never submitted by the app.
 */
export default {
  kind: "hardpull",
  id: "us-bank-cash-plus-apply",
  name: "U.S. Bank Cash+",
  startUrl: "https://onboarding.usbank.com/access/card-usbank-diy-cashplus?offerId=WRH8D23H2R&locationCode=8069&sourceCode=88256",
  allowedDomains: ["usbank.com"],
  async fill(ctx) {
    // The prefill page asks the mobile number and the SSN's last 4, then texts a code: never used.
    await clickButtonIfShown(ctx.cdp, /^apply manually$/i, 15_000);
    return fillApplication(ctx);
  },
} satisfies HardPullAdapter;
