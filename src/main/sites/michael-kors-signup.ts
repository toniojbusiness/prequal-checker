import { leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { AdapterContext, SignupAdapter } from "../adapters/types";

/** The site's password rule (the box's pattern): 8 to 20 characters with an uppercase and a lowercase letter, a number and a special character, and no spaces. */
const PASSWORD_RULE = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*\W)(?!.*\s).{8,20}$/;

/**
 * The optional phone number: the email list box, which the site ticks itself and is left
 * ticked, consents to marketing "by email, phone, messages and mail to the contact information
 * I am submitting", so a number would sign it up for marketing calls and texts too.
 */
const QUESTIONS: SiteQuestion[] = [{ id: "optionalPhone", ask: [/dwfrm_profile_customer_phone/], controls: ["text"], answer: () => leave() }];

/**
 * OwnID's passkey widget puts two unnamed, hidden password boxes marked as saved passwords
 * (autocomplete="current-password") in the form, for password managers, which make it read as a
 * sign-in form, whose boxes a sign-up never fills. They are taken out of the form's reach.
 */
async function quietDecoys(ctx: AdapterContext): Promise<void> {
  await ctx.cdp.evaluate(`document.querySelectorAll('form.registration input[type="password"][autocomplete="current-password"]:not([name])').forEach(el => { el.setAttribute("autocomplete", "off"); el.disabled = true; })`);
}

/**
 * Michael Kors' create-account page is one form: first and last name, email, a password, an
 * optional phone (left, see QUESTIONS) and the email list box. Its "JOIN KORSVIP"
 * (register.js, account/user-registration) creates the account in the free KORSVIP tier and
 * agrees to its terms by the click itself; the site copies the email into its hidden confirm box
 * on that click. An invisible reCAPTCHA scores the click and can raise a challenge, which goes
 * to the user. The footer's email sign-up is another form, never filled.
 */
export default {
  kind: "signup",
  id: "michael-kors-signup",
  name: "Michael Kors",
  startUrl: "https://www.michaelkors.com/account/createAccount/",
  allowedDomains: ["michaelkors.com"],
  async fill(ctx) {
    const form = "form.registration";
    await ctx.cdp.waitFor(`${form} input[name="dwfrm_profile_customer_email"]`, 30_000);
    await quietDecoys(ctx);
    // Another saved password would be refused, so the user picks one for this site.
    const fits = PASSWORD_RULE.test(ctx.profile.accountPassword);
    if (!fits) ctx.log("Michael Kors takes only passwords of 8 to 20 characters with an uppercase and a lowercase letter, a number and a special character, and your saved password isn't one, so choose one for this site");
    const run = fits ? ctx : { ...ctx, profile: { ...ctx.profile, accountPassword: "" } };
    // One page, so there is never a button to advance with.
    return fillSteps(run, {
      next: /(?!)/,
      submit: /^join korsvip$/i,
      signUp: true,
      form,
      questions: QUESTIONS,
      maxSteps: 2,
      // The widget can put its boxes back.
      beforePage: (ctx) => quietDecoys(ctx),
    });
  },
} satisfies SignupAdapter;
