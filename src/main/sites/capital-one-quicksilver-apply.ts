import { fillApplication } from "../adapters/kit/application";
import type { HardPullAdapter } from "../adapters/types";

/**
 * The Capital One Quicksilver card's application (capitalone.com/credit-cards/quicksilver/, "Apply
 * now"), on the platform Capital One's pre-approval runs on (capital-one.ts): one long page whose
 * questions show a step at a time, each with its "Next", and an optional first question to skip.
 * Filled up to the step that may send it (the one with the SSN, or the terms and its submit), for
 * the user to review and submit; never submitted by the app.
 */
export default {
  kind: "hardpull",
  id: "capital-one-quicksilver-apply",
  name: "Capital One Quicksilver",
  startUrl: "https://www.capitalone.com/apply/credit-cards/?marketableOfferId=42700",
  allowedDomains: ["capitalone.com"],
  fill: (ctx) => fillApplication(ctx, { next: /^next$/i, skip: /^skip question$/i, maxSteps: 16 }),
} satisfies HardPullAdapter;
