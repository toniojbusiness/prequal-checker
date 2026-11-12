import { fillApplication } from "../adapters/kit/application";
import type { HardPullAdapter } from "../adapters/types";

/**
 * The Wells Fargo Active Cash card's application
 * (creditcards.wellsfargo.com/active-cash-credit-card/, "Apply now"), on apply.wellsfargo.com.
 * Filled up to the step that may send it, for the user to review and submit; never submitted by
 * the app.
 */
export default {
  kind: "hardpull",
  id: "wells-fargo-active-cash-apply",
  name: "Wells Fargo Active Cash",
  startUrl: "https://apply.wellsfargo.com/getting_started?sub_channel=WEB&vendor_code=WF&product_code=CC&subproduct_code=AC&applicationtype=consumercreditcard",
  allowedDomains: ["wellsfargo.com"],
  fill: (ctx) => fillApplication(ctx),
} satisfies HardPullAdapter;
