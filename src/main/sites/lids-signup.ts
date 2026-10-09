import { text, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";
import { closeSignUpAndSave } from "./families/fanatics";

/** The site's password rule, the boxes' only label: "(8-20 characters)". */
const PASSWORD_RULE = /^.{8,20}$/;

/** Both password boxes are labelled only with the rule, so the global password question misses them. */
const QUESTIONS: SiteQuestion[] = [
  {
    id: "accountPassword",
    ask: [/^\(8-20 characters\)/],
    controls: ["text"],
    answer: (p, f) => (p.accountPassword && f.inputType === "password" ? text(p.accountPassword) : null),
  },
];

/**
 * Lids' "Register" page is one form: first and last name, email, and a password twice, ending
 * in "Create an account", which creates the account. The page says "By signing up, you agree to
 * our Terms of Use, FanCash Policy, & Privacy Policy": there is no terms box, and no marketing
 * box. A known email gets "An account with this email already exists". The form is read alone,
 * leaving the footer's sign-up and the platform's email-offer pop-up, which is closed whenever
 * it shows; the promotion bubble that opens with the page is no modal and closes itself.
 *
 * Lids runs on Fanatics' storefront platform (fanatics-signup.ts), earns Fanatics' FanCash, and
 * its Google sign-in notice reads "If you created your Fanatics account with Google, please
 * checkout on fanatics.com", so its accounts may be Fanatics accounts: a Lids run that finds an
 * existing account after a Fanatics sign-up would show that.
 */
export default {
  kind: "signup",
  id: "lids-signup",
  name: "Lids",
  startUrl: "https://www.lids.com/register",
  allowedDomains: ["lids.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor("#passwordConfirmInput", 30_000);
    // Any other saved password would be refused, so the user picks one for this site.
    const fits = PASSWORD_RULE.test(ctx.profile.accountPassword);
    if (!fits) ctx.log("Lids takes only passwords of 8 to 20 characters, and your saved password isn't one, so choose one for this site");
    const run = fits ? ctx : { ...ctx, profile: { ...ctx.profile, accountPassword: "" } };
    // One page, so there is never a button to advance with.
    return fillSteps(run, {
      next: /(?!)/,
      submit: /^create an account$/i,
      signUp: true,
      form: "form:has(#passwordConfirmInput)",
      questions: QUESTIONS,
      beforePage: async ({ cdp }) => {
        await closeSignUpAndSave(cdp);
      },
      maxSteps: 2,
    });
  },
} satisfies SignupAdapter;
