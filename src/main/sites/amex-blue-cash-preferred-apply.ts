import { fillApplication } from "../adapters/kit/application";
import type { HardPullAdapter } from "../adapters/types";

/**
 * The Blue Cash Preferred Card's application
 * (americanexpress.com/us/credit-cards/card/blue-cash-preferred/, "Apply Now"), on the same
 * application as the Blue Cash Everyday's (amex-blue-cash-everyday-apply.ts). Filled up to the
 * step that may send it, for the user to review and submit; never submitted by the app.
 */
export default {
  kind: "hardpull",
  id: "amex-blue-cash-preferred-apply",
  name: "American Express Blue Cash Preferred",
  startUrl: "https://www.americanexpress.com/us/credit-cards/card-application/apply/blue-cash-preferred-credit-card/25330-10-0",
  allowedDomains: ["americanexpress.com", "aexp-static.com"],
  fill: (ctx) => fillApplication(ctx),
} satisfies HardPullAdapter;
