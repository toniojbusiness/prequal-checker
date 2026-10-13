import { closeOfferPopup } from "../adapters/kit/overlays";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Hickory Farms (gift baskets and specialty foods), on Salesforce Commerce Cloud: its create page asks the name, email and password twice, with an emails box left unticked; "Sign Up", outside the form, creates the account. Its offer pop-up is closed first. */
export default {
  kind: "signup",
  id: "hickoryfarms-signup",
  name: "Hickory Farms",
  startUrl: "https://www.hickoryfarms.com/register",
  allowedDomains: ["hickoryfarms.com"],
  category: "retail-food",
  async fill(ctx) {
    await ctx.cdp.waitFor('input[type="password"]', 30_000);
    await closeOfferPopup(ctx);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
