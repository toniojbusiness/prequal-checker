import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * A Journeys account is a free Journeys All Access rewards membership, for Journeys and
 * Journeys Kidz. One page (name, email, birthday, phone, ZIP, password twice, an optional text
 * alerts box) ending in "Join Now", whose click agrees to the terms.
 */
export default {
  kind: "signup",
  id: "journeys-signup",
  name: "Journeys",
  startUrl: "https://www.journeys.com/account/join",
  allowedDomains: ["journeys.com"],
  // One page, so there is never a button to advance with.
  fill: (ctx) => fillSteps(ctx, { next: /(?!)/, submit: /^join now$/i, signUp: true, maxSteps: 2 }),
} satisfies SignupAdapter;
