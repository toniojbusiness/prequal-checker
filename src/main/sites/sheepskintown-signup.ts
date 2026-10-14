import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Sheepskin Town (sheepskin rugs), on its own site: its create form asks the name, email and a password, with a required privacy box (ticked) and an email-notifications box (left unticked); "Save" creates the account. */
export default {
  kind: "signup",
  id: "sheepskintown-signup",
  name: "Sheepskin Town",
  startUrl: "https://www.sheepskintown.com/login?create_account=1",
  allowedDomains: ["sheepskintown.com"],
  category: "retail-home",
  async fill(ctx) {
    const form = 'form:has(input[type="password"]):has(input[name*="first" i], input[id*="first" i], input[name*="name" i])';
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^save$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
