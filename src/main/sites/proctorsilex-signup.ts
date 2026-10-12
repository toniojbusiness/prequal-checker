import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";
import { clickIfShown } from "../adapters/kit/popups";

/**
 * Proctor Silex's own site (Hamilton Beach Brands): names, address, phone, email, password twice
 * and an offers box, unticked; "Complete My Registration" makes the account.
 */
export default {
  kind: "signup",
  id: "proctorsilex-signup",
  name: "Proctor Silex",
  startUrl: "https://www.proctorsilex.com/register",
  allowedDomains: ["proctorsilex.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('form#register input#password2', 30_000);
    // Its TrustArc cookie notice covers the form: "Required Only" where it shows on the page, else
    // its overlay, drawn around a frame from TrustArc's own domain, is taken away as its close would.
    if (!(await clickIfShown(ctx.cdp, "#truste-consent-required", 8000))) {
      await ctx.cdp.evaluate(`(() => { document.querySelectorAll('.truste_overlay, .truste_box_overlay, [id^="pop-div"]').forEach((e) => e.remove()); return true; })()`);
    }
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^complete my registration$/i, signUp: true, form: 'form#register', maxSteps: 2 });
  },
} satisfies SignupAdapter;
