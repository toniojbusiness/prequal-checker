import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * SmartPak's own site: name, email, phone, optional barn details, address and password, with
 * reCAPTCHA v3 (no box); "Save and Continue" makes the account.
 */
export default {
  kind: "signup",
  id: "smartpak-signup",
  name: "SmartPak",
  startUrl: "https://www.smartpakequine.com/account/Register?create=true",
  allowedDomains: ["smartpakequine.com", "smartpak.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('form#registerme input[type="password"]', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^save and continue$/i, signUp: true, form: 'form#registerme', existingAccount: /\bemail address is already associated with a smartpak account\b/i, maxSteps: 2 });
  },
} satisfies SignupAdapter;
