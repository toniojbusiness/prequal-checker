import { clickButtonIfShown } from "../adapters/kit/popups";
import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * GCFGlobal (LearnFree, the Goodwill Community Foundation), on its own site: a free learning
 * account from one form with the name, email, the password twice and a goal picker. "Sign Up"
 * creates it.
 */
export default {
  kind: "signup",
  id: "learnfree-signup",
  name: "GCFGlobal (LearnFree)",
  startUrl: "https://www.learnfree.org/signup",
  allowedDomains: ["learnfree.org"],
  category: "education",
  emailed: { from: ["learnfree.org", "gcfglobal.org"] },
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    // Its cookie notice ("Ok" or "No thanks - I'm full") holds the form's button at "Waiting for cookies...".
    await clickButtonIfShown(ctx.cdp, /^no thanks\b/i, 10_000);
    return fillSteps(ctx, { next: /(?!)/, submit: /^verify$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
