import { leave, type SiteQuestion } from "../../adapters/questions";
import { fillSteps } from "../../adapters/stepFiller";
import type { AdapterContext, SignupAdapter } from "../../adapters/types";

/** Tapestry's password rule (isvalid-password in login.js): at least 8 characters with a number and a letter. */
const PASSWORD_RULE = /^(?=.*\d)(?=.*[A-Za-z]).{8,}$/;

/**
 * The mobile number is optional and only for marketing texts (its tooltip: "Enter your number
 * to be the first to know about exclusive offers, new launches and more via text message"), and
 * a number given at sign-up is what the stores' verify-your-number step (Account-VerifyAccount,
 * a texted code) works from where a brand turns that step on, so it is left.
 */
const QUESTIONS: SiteQuestion[] = [{ id: "optionalPhone", ask: [/dwfrm_profile_customer_phone/], controls: ["text"], answer: () => leave() }];

/**
 * The email and texts sign-up box Coach's marketing script opens over the bottom right of the
 * page, over the form. Its close button is inside the box's own frame, so the box is kept
 * hidden instead.
 */
const HIDE_LIGHTBOX = `(() => {
  if (document.getElementById("pq-hide-lightbox")) return;
  const style = document.createElement("style");
  style.id = "pq-hide-lightbox";
  style.textContent = ".preloaded_lightbox { display: none !important; }";
  document.head.append(style);
})()`;

const hideLightbox = (ctx: AdapterContext) => ctx.cdp.evaluate<void>(HIDE_LIGHTBOX);

/**
 * Coach and Kate Spade (Tapestry) run one Salesforce storefront but not accounts: each brand is
 * its own site (Sites-coh_us_one-Site, Sites-ks_us_rt-Site). The account-login page shows the
 * sign-in box (email first, "CONTINUE") beside the create-account form: first and last name,
 * email, a password, an optional mobile number (left, see QUESTIONS), the brand's email list box,
 * which the site ticks itself and is left ticked, and on Coach an optional marketing-texts box,
 * left unticked. The form's "CREATE ACCOUNT" creates the account, agreeing to the terms by the
 * click itself. The form carries a reCAPTCHA Enterprise checkbox on every load: the run fills
 * the rest and the user ticks it (captchaAtSubmit) before the run clicks "CREATE ACCOUNT". The
 * footer's email sign-up is another form, never filled.
 */
export function tapestrySignup(id: string, name: string, domain: string): SignupAdapter {
  return {
    kind: "signup",
    id,
    name,
    startUrl: `https://www.${domain}/account-login`,
    allowedDomains: [domain],
    captchaAtSubmit: true,
    async fill(ctx) {
      const form = "form.registration";
      await ctx.cdp.waitFor(`${form} input[name="dwfrm_profile_customer_email"]`, 30_000);
      await hideLightbox(ctx);
      // Another saved password would be refused, so the user picks one for this site.
      const fits = PASSWORD_RULE.test(ctx.profile.accountPassword);
      if (!fits) ctx.log(`${name} takes only passwords of at least 8 characters with a number and a letter, and your saved password isn't one, so choose one for this site`);
      const run = fits ? ctx : { ...ctx, profile: { ...ctx.profile, accountPassword: "" } };
      // One form, so there is never a button to advance with.
      return fillSteps(run, {
        next: /(?!)/,
        submit: /^create account$/i,
        signUp: true,
        form,
        questions: QUESTIONS,
        maxSteps: 2,
        // The box can open after the first look.
        beforePage: hideLightbox,
      });
    },
  };
}
