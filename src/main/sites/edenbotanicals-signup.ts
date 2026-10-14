import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Eden Botanicals (essential oils and aromatics), on its own site: last and first name, email, the
 * password twice and a newsletter box, unticked if the site ticks it; "Create my account" makes the
 * account. The footer's newsletter form is never filled.
 */
export default {
  kind: "signup",
  id: "edenbotanicals-signup",
  name: "Eden Botanicals",
  startUrl: "https://www.edenbotanicals.com/register",
  allowedDomains: ["edenbotanicals.com"],
  category: "retail-beauty",
  async fill(ctx) {
    const form = 'form:has(input#firstname):has(input[type="password"])';
    await ctx.cdp.waitFor(`${form} input[type="password"]`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create my account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
