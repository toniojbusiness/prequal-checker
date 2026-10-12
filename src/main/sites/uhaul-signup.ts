import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * U-Haul, on its own site: a free account from one form with the email, mobile number, name,
 * country, the password twice and a terms box, under an invisible reCAPTCHA Enterprise badge (no
 * box). "Continue" creates it. The terms box is drawn off screen behind its label, so it is ticked
 * by its own click first.
 */
export default {
  kind: "signup",
  id: "uhaul-signup",
  name: "U-Haul",
  startUrl: "https://www.uhaul.com/Auth/Account/Create/",
  allowedDomains: ["uhaul.com"],
  category: "services",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    await ctx.cdp.evaluate(`(() => { const box = document.querySelector('input[name="AgreeTermsOfUse"]'); if (box && !box.checked) box.click(); })()`);
    return fillSteps(ctx, { next: /(?!)/, submit: /^continue$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
