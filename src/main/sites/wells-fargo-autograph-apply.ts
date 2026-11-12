import { fillApplication } from "../adapters/kit/application";
import type { HardPullAdapter } from "../adapters/types";

/**
 * The Wells Fargo Autograph card's application
 * (creditcards.wellsfargo.com/autograph-visa-credit-card/, "Apply now"), on apply.wellsfargo.com
 * as the Active Cash's (wells-fargo-active-cash-apply.ts). Filled up to the step that may send it,
 * for the user to review and submit; never submitted by the app.
 */
export default {
  kind: "hardpull",
  id: "wells-fargo-autograph-apply",
  name: "Wells Fargo Autograph",
  startUrl: "https://apply.wellsfargo.com/getting_started?sub_channel=WEB&vendor_code=WF&product_code=CC&subproduct_code=AU&applicationtype=consumercreditcard",
  allowedDomains: ["wellsfargo.com"],
  fill: (ctx) => fillApplication(ctx),
} satisfies HardPullAdapter;
