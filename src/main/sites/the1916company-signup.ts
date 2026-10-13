import { clickButtonIfShown } from "../adapters/kit/popups";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** The 1916 Company (pre-owned luxury watches and jewelry), on its own site: its register page asks the name, email and password twice, with an offers box left unticked; "Create an Account", outside the form, creates the account. Its app banner is dismissed first. */
export default {
  kind: "signup",
  id: "the1916company-signup",
  name: "The 1916 Company",
  startUrl: "https://www.the1916company.com/register/",
  allowedDomains: ["the1916company.com"],
  category: "retail-jewelry",
  async fill(ctx) {
    await clickButtonIfShown(ctx.cdp, /^dismiss for 3 days$/i);
    await ctx.cdp.waitFor('input[type="password"]', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create an account$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
