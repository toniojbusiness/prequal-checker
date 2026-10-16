import { clickButtonIfShown } from "../../adapters/kit/popups";
import { withPasswordRule } from "../../adapters/kit/password";
import { fillSteps } from "../../adapters/stepFiller";
import type { SignupAdapter } from "../../adapters/types";

/**
 * CCA Global Partners' member flooring stores (Carpet One Floor & Home, Flooring America, The
 * Floor Trader), each on its own domain with the same Enspire account form at /account/register:
 * the email and the password twice (8 or more, with upper and lower case, a digit and one of
 * . @ $ ! % * ? &). "Register" sends it by AJAX. The hidden UserName box is the platform's own and
 * left alone. Its cookie bar, which only has "Ok", is closed first so it covers nothing.
 */
export function ccaGlobalSignup(id: string, name: string, domain: string): SignupAdapter {
  return {
    kind: "signup",
    id,
    name,
    startUrl: `https://www.${domain}/account/register`,
    allowedDomains: [domain],
    category: "retail-home",
    async fill(ctx) {
      const form = 'form[action="/myaccount/register"]';
      await ctx.cdp.waitFor(`${form} #ConfirmPassword`, 30_000);
      await clickButtonIfShown(ctx.cdp, /^ok$/i, 3000);
      const fill = withPasswordRule(
        ctx,
        /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[.@$!%*?&])[A-Za-z\d.@$!%*?&]{8,}$/,
        "CCA Global's flooring stores take only passwords of 8 or more letters, digits and . @ $ ! % * ? &, with upper and lower case, a digit and one of those",
      );
      // One form, so there is never a button to advance with.
      return fillSteps(fill, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
    },
  };
}
