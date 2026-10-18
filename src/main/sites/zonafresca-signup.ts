import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Zona Fresca (fresh Mexican grill restaurants, South Florida), on its own online-ordering site: its
 * register page asks first and last name, email, mobile phone, the password twice and the billing ZIP
 * code; "Submit" makes the account.
 */
export default {
  kind: "signup",
  id: "zonafresca-signup",
  name: "Zona Fresca",
  startUrl: "https://zonafresca.com/order/register",
  allowedDomains: ["zonafresca.com"],
  category: "dining",
  async fill(ctx) {
    const form = "form#pcartForm";
    await ctx.cdp.waitFor(`${form} input#pcacctpass2`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^submit$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
