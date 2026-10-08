import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Nordstrom and Nordstrom Rack share one account: either site's "Sign In | Create Account" page
 * asks for the email first, then Next shows the create-account form for a new email and the
 * password step for a known one.
 */
export default {
  kind: "signup",
  id: "nordstrom-signup",
  name: "Nordstrom and Nordstrom Rack",
  startUrl: "https://www.nordstrom.com/signin",
  allowedDomains: ["nordstrom.com"],
  fill: (ctx) => fillSteps(ctx, { next: /^next$/i, submit: /^create account$/i, signUp: true, maxSteps: 4 }),
} satisfies SignupAdapter;
