import { fillApplication } from "../adapters/kit/application";
import type { HardPullAdapter } from "../adapters/types";

/**
 * The Blue Cash Everyday Card's application
 * (americanexpress.com/us/credit-cards/card/blue-cash-everyday/, "Apply Now"), its scripts from
 * American Express's aexp-static.com. Filled up to the step that may send it, for the user to
 * review and submit; never submitted by the app.
 */
export default {
  kind: "hardpull",
  id: "amex-blue-cash-everyday-apply",
  name: "American Express Blue Cash Everyday",
  startUrl: "https://www.americanexpress.com/us/credit-cards/card-application/apply/blue-cash-everyday-credit-card/25330-10-0",
  allowedDomains: ["americanexpress.com", "aexp-static.com"],
  fill: (ctx) => fillApplication(ctx),
} satisfies HardPullAdapter;
