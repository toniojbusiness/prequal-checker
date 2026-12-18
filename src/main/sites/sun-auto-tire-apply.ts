import { fillApplication } from "../adapters/kit/application";
import type { HardPullAdapter } from "../adapters/types";

/**
 * The Sun Auto Tire & Service Credit Card's application, which CFNA (Credit First National
 * Association) issues, on cfna.com: the address sunautoservice.com/financing links its "Apply Now"
 * to, and that page's own "Apply Now". Filled up to the step that may send it, for the user to
 * review and submit; never submitted by the app.
 */
export default {
  kind: "hardpull",
  id: "sun-auto-tire-apply",
  name: "Sun Auto Tire & Service Credit Card",
  startUrl: "https://www.cfna.com/sunautotireservice-credit-card/apply-now",
  allowedDomains: ["cfna.com"],
  fill: (ctx) => fillApplication(ctx),
} satisfies HardPullAdapter;
