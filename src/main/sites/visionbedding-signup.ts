import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * VisionBedding (custom-printed bedding, curtains and rugs, Pierre, South Dakota), on its own
 * site: /account/register asks first and last name, the email, an optional phone and the password
 * twice; its "Register" creates the account. The confirmation box has no label of its own (only
 * "passconf" for a name), so it is named "Confirm Password" first. The pop-up "LOGIN" box is never
 * sent.
 */
export default {
  kind: "signup",
  id: "visionbedding-signup",
  name: "VisionBedding",
  startUrl: "https://www.visionbedding.com/account/register",
  allowedDomains: ["visionbedding.com"],
  category: "retail-home",
  async fill(ctx) {
    const form = 'form[action$="/account/register"]';
    await ctx.cdp.waitFor(`${form} input[name="passconf"]`, 30_000);
    await ctx.cdp.evaluate(`(document.querySelector('${form} input[name="passconf"]')?.setAttribute("aria-label", "Confirm Password"), true)`);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
