import { fillApplication } from "../adapters/kit/application";
import type { HardPullAdapter } from "../adapters/types";

/**
 * The Discover it Cash Back card's application (discover.com/credit-cards/cash-back/it-card/,
 * "Apply now"): Discover is part of Capital One, and its cards are applied for on Capital One's
 * application platform (capital-one-quicksilver-apply.ts), its steps one page each, with Continue.
 * Filled up to the step that may send it, for the user to review and submit; never submitted by
 * the app.
 */
export default {
  kind: "hardpull",
  id: "discover-it-apply",
  name: "Discover it Cash Back",
  startUrl: "https://www.capitalone.com/apply/credit-cards/discover/?marketableOfferId=42588",
  allowedDomains: ["capitalone.com", "discover.com"],
  fill: (ctx) => fillApplication(ctx, { maxSteps: 16 }),
} satisfies HardPullAdapter;
