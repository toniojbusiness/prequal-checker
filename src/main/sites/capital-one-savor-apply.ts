import { fillApplication } from "../adapters/kit/application";
import type { HardPullAdapter } from "../adapters/types";

/**
 * The Capital One Savor card's application (capitalone.com/credit-cards/savor/, "Apply now"), on
 * the same application platform as the Quicksilver's (capital-one-quicksilver-apply.ts): one long
 * page whose questions show a step at a time, each with its "Next". Filled up to the step that may
 * send it, for the user to review and submit; never submitted by the app.
 */
export default {
  kind: "hardpull",
  id: "capital-one-savor-apply",
  name: "Capital One Savor",
  startUrl: "https://www.capitalone.com/apply/credit-cards/?marketableOfferId=42709",
  allowedDomains: ["capitalone.com"],
  fill: (ctx) => fillApplication(ctx, { next: /^next$/i, skip: /^skip question$/i, maxSteps: 16 }),
} satisfies HardPullAdapter;
