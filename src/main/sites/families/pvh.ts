import { closeOfferPopup } from "../../adapters/kit/overlays";
import { fillSteps } from "../../adapters/stepFiller";
import type { SignupAdapter } from "../../adapters/types";

/**
 * PVH's password rule (passwordOnSubmitValidation in the stores' main.js): at least 6
 * characters with a digit, an uppercase and a lowercase letter, no character 4 times in a row
 * or more than 4 times in all, and not the email itself.
 */
function fitsPassword(password: string, email: string): boolean {
  if (!/^(?=.*\d)(?=.*[a-z])(?=.*[A-Z]).{6,}$/.test(password) || /(.)\1{3}/.test(password) || password === email) return false;
  const counts = new Map<string, number>();
  for (const c of password) counts.set(c, (counts.get(c) ?? 0) + 1);
  return [...counts.values()].every((n) => n <= 4);
}

/**
 * Tommy Hilfiger and Calvin Klein (PVH) run one Salesforce storefront but not accounts: each
 * brand is its own site (Sites-PVHTHUS-Site, Sites-PVHCKUS-Site) with its own rewards program
 * (Hilfiger Club, My Calvin Rewards). The login page offers only a sign-in and an emailed
 * sign-in code; /en/createaccount is the create-account page, one form: first and last name,
 * email, a password, and a promotional email box the site ticks itself, left ticked. Its
 * "Create Account" (login.js's register handler, Account-SubmitRegistration) creates the
 * account and joins the program, agreeing to the terms by the click itself. Attentive's
 * text-offers pop-up opens a few seconds in and is closed.
 */
export function pvhSignup(id: string, name: string, origin: string, domain: string): SignupAdapter {
  return {
    kind: "signup",
    id,
    name,
    startUrl: `${origin}/en/createaccount`,
    allowedDomains: [domain],
    async fill(ctx) {
      const form = "form.registration";
      await ctx.cdp.waitFor(`${form} input[name="dwfrm_profile_customer_email"]`, 30_000);
      await closeOfferPopup(ctx);
      // Another saved password would be refused, so the user picks one for this site.
      const fits = fitsPassword(ctx.profile.accountPassword, ctx.profile.email);
      if (!fits) ctx.log(`${name} takes only passwords of at least 6 characters with a digit, an uppercase and a lowercase letter, and no character more than 4 times, and your saved password isn't one, so choose one for this site`);
      const run = fits ? ctx : { ...ctx, profile: { ...ctx.profile, accountPassword: "" } };
      // One page, so there is never a button to advance with.
      return fillSteps(run, {
        next: /(?!)/,
        submit: /^create account$/i,
        signUp: true,
        form,
        maxSteps: 2,
        // Attentive's pop-up can open after the first look.
        beforePage: (ctx) => closeOfferPopup(ctx, 1000),
      });
    },
  };
}
