import { fillApplication } from "../adapters/kit/application";
import type { HardPullAdapter } from "../adapters/types";

/**
 * The Total Visa card's application (totalcardvisa.com, "Apply in 4 easy steps"), a full
 * application with no pre-qualification; the card charges a program fee once approved. Filled up
 * to the step that may send it, for the user to review and submit; never submitted by the app.
 */
export default {
  kind: "hardpull",
  id: "total-visa-apply",
  name: "Total Visa",
  startUrl: "https://totalcardvisa.com/",
  allowedDomains: ["totalcardvisa.com"],
  fill: (ctx) => fillApplication(ctx),
} satisfies HardPullAdapter;
