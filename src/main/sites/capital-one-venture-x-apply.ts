import { fillApplication } from "../adapters/kit/application";
import type { HardPullAdapter } from "../adapters/types";

/**
 * The Capital One Venture X card's application (capitalone.com/credit-cards/venture-x/, "Apply
 * now"), on the same application platform as the Quicksilver's (capital-one-quicksilver-apply.ts).
 * Filled up to the step that may send it, for the user to review and submit; never submitted by
 * the app.
 */
export default {
  kind: "hardpull",
  id: "capital-one-venture-x-apply",
  name: "Capital One Venture X",
  startUrl: "https://www.capitalone.com/apply/credit-cards/?marketableOfferId=42623",
  allowedDomains: ["capitalone.com"],
  fill: (ctx) => fillApplication(ctx, { next: /^next$/i, skip: /^skip question$/i, maxSteps: 16 }),
} satisfies HardPullAdapter;
