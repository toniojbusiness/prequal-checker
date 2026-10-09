import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Article's /signup page (where its email-first "Log In or Register" page sends a new email) is
 * one form: first and last name, email, password twice, an "I agree to the Terms & Conditions"
 * box, which is ticked, and a promotional emails box, which starts ticked for US visitors and is
 * left as it is, so the account receives Article's emails unless the user unticks it. Above
 * "CREATE ACCOUNT" sits a reCAPTCHA Enterprise checkbox (rendered when the site turns its
 * register CAPTCHA on, seen on every load), which the run leaves for the user to tick once the
 * form is filled. The country picker outside the form and the footer's email box are not the
 * form's, so the scan is kept to it.
 */
export default {
  kind: "signup",
  id: "article-signup",
  name: "Article",
  startUrl: "https://www.article.com/signup",
  allowedDomains: ["article.com"],
  captchaAtSubmit: true,
  async fill(ctx) {
    await ctx.cdp.waitFor('form.signup-form input[name="passwordConfirm"]', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form: "form.signup-form", maxSteps: 2 });
  },
} satisfies SignupAdapter;
