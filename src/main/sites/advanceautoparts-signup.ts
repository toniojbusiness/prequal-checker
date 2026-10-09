import { clickButton, fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** The create-account dialog, over the home page. */
const FORM = '[role="dialog"]:has(form)';

/**
 * Advance Auto Parts creates accounts in a dialog opened from the account menu: "Create Account"
 * under the header's "Sign In" (the hamburger menu in a narrow window). It asks for the mobile
 * number first ("Please enter mobile phone number to verify whether you have an existing account
 * or not") and "Enter" looks it up; for a new number the dialog then shows the create form, read
 * from the page's script (the explorer can't type the number): first and last name, email, a
 * five-digit ZIP code and a password, "Send rewards and coupons to my mobile number" (off) and
 * "Remember Me" (on), both left as they are, then "Create Account". A known number shows
 * "Existing Account Found using that phone number"; its "Confirm Ownership" step would text or
 * call a code, but only for that known account, so a new number gets no code before the account
 * is created. Creating the account also joins the Advance Rewards loyalty program, by the
 * dialog's own wording. The page runs an invisible reCAPTCHA Enterprise; a challenge that shows
 * goes to the user.
 */
export default {
  kind: "signup",
  id: "advanceautoparts-signup",
  name: "Advance Auto Parts",
  startUrl: "https://shop.advanceautoparts.com/",
  allowedDomains: ["advanceautoparts.com"],
  async fill(ctx) {
    await clickButton(ctx.cdp, /^(sign in|open hamburger menu)$/i, 30_000);
    await clickButton(ctx.cdp, /^create account$/i);
    await ctx.cdp.waitFor(`${FORM} input[name="phone"]`, 15_000);
    return fillSteps(ctx, {
      next: /^enter$/i,
      submit: /^create account$/i,
      signUp: true,
      form: FORM,
      existingAccount: /\bexisting account found using that phone number\b/i,
      // The number's lookup takes a moment after "Enter": wait for the create form it brings.
      beforePage: async ({ cdp }) => {
        const lookingUp = await cdp.evaluate<boolean>(`(() => { const phone = document.querySelector('${FORM} input[name="phone"]'); return !!phone && phone.value !== "" && !document.querySelector('${FORM} input[name="firstName"]'); })()`);
        if (lookingUp) await cdp.waitFor(`${FORM} input[name="firstName"]`, 15_000).catch(() => undefined);
      },
      maxSteps: 4,
    });
  },
} satisfies SignupAdapter;
