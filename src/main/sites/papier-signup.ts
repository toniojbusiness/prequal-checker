import { clickLink } from "../adapters/kit/links";
import { clickButtonIfShown } from "../adapters/kit/popups";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Papier (stationery, notebooks and cards), on its own US store. Its sign-in page's create link opens
 * the sign-up form: first and last name, the date of birth as day, month and year boxes, email, one
 * password and "Email me 10% off my first order", unticked if the site ticks it; "Sign up" makes the
 * account.
 */
export default {
  kind: "signup",
  id: "papier-signup",
  name: "Papier",
  startUrl: "https://www.papier.com/users/sign_in",
  allowedDomains: ["papier.com"],
  category: "retail-print",
  async fill(ctx) {
    await clickButtonIfShown(ctx.cdp, /^(no,? thanks|close)$/i, 3000);
    await clickLink(ctx.cdp, /^(create (an )?account|sign up)$/i);
    const form = 'form:has(input#user_password):has(input#user_first_name)';
    await ctx.cdp.waitFor(`${form} input#user_password`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
