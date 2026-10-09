import { clickButton, fillSteps } from "../adapters/stepFiller";
import type { AdapterContext, SignupAdapter } from "../adapters/types";
import { clickLink } from "../adapters/kit/links";

const FORM = 'form:has(input[name="confirmPasswordField"])';

/**
 * Havertys' create form (Adobe Commerce's account drop-in) marks its new password as the one
 * already saved (autocomplete="current-password"), which reads as a sign-in form, whose boxes a
 * sign-up never fills. It is the create-account form (its second box retypes the password), so
 * the hint is corrected first.
 */
async function markNewPassword(ctx: AdapterContext): Promise<void> {
  await ctx.cdp.evaluate(`document.querySelectorAll('${FORM} input[type="password"][autocomplete="current-password"]').forEach(el => el.setAttribute("autocomplete", "new-password"))`);
}

/**
 * Havertys has no create-account address: the home page's "My Account" opens a "Sign In or
 * Create an Account" dialog, whose "Create an Account" button swaps in the create form: first
 * and last name, email, a password and the password again. "Create account" agrees to the terms
 * by the click itself; there is no terms box. The dialog's "Already have an account? Sign In"
 * goes back and is never clicked.
 */
export default {
  kind: "signup",
  id: "havertys-signup",
  name: "Havertys",
  startUrl: "https://www.havertys.com/",
  allowedDomains: ["havertys.com"],
  async fill(ctx) {
    await clickLink(ctx.cdp, /^my account$/i, 30_000);
    await clickButton(ctx.cdp, /^create an account$/i);
    await ctx.cdp.waitFor(`${FORM} input[name="firstName"]`, 30_000);
    await markNewPassword(ctx);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, {
      next: /(?!)/,
      submit: /^create account$/i,
      signUp: true,
      form: FORM,
      // The drop-in may draw the form again.
      beforePage: (ctx) => markNewPassword(ctx),
      maxSteps: 2,
    });
  },
} satisfies SignupAdapter;
