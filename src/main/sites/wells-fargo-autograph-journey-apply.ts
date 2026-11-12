import { fillApplication } from "../adapters/kit/application";
import type { HardPullAdapter } from "../adapters/types";

/**
 * The Wells Fargo Autograph Journey card's application
 * (creditcards.wellsfargo.com/autograph-journey-visa-credit-card/, "Apply now"), on
 * apply.wellsfargo.com as the Active Cash's (wells-fargo-active-cash-apply.ts). Filled up to the
 * step that may send it, for the user to review and submit; never submitted by the app.
 */
export default {
  kind: "hardpull",
  id: "wells-fargo-autograph-journey-apply",
  name: "Wells Fargo Autograph Journey",
  startUrl: "https://apply.wellsfargo.com/getting_started?sub_channel=WEB&vendor_code=WF&product_code=CC&subproduct_code=MT&applicationtype=consumercreditcard",
  allowedDomains: ["wellsfargo.com"],
  fill: (ctx) => fillApplication(ctx),
} satisfies HardPullAdapter;
