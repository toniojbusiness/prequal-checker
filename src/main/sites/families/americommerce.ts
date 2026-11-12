import { closeKlaviyoPopup } from "../../adapters/kit/popups";
import { text, type SiteQuestion } from "../../adapters/questions";
import { fillSteps } from "../../adapters/stepFiller";
import type { Category } from "../../../shared/categories";
import type { SignupAdapter } from "../../adapters/types";

/** The registration boxes, whose labels aren't tied to them, by their ids. */
const NAMES: Record<string, string> = {
  txtFirstName: "First Name",
  txtLastName: "Last Name",
  txtEmail: "Email Address",
  txtDisplayName: "Display Name",
  txtPassword1: "Password",
  txtPassword2: "Confirm Password",
  chkMailingList: "Keep me informed about new products and specials",
};

/** Its "Display Name", which some stores require though it carries no mark: the profile's username. */
const QUESTIONS: SiteQuestion[] = [{ id: "username", ask: [/^display name\b/], controls: ["text"], answer: (p) => (p.username ? text(p.username) : null) }];

/**
 * A store's free account on Cart.com's AmeriCommerce storefront (ASP.NET), which serves each
 * store's own site: /store/register.aspx carries a "Secure Sign-in" box and a "Registration" box
 * (a `div.panel` in the older theme, a `div.Register-form` in the newer one)
 * asking first and last name, the email, a display name (the profile's username, as some stores
 * require it) and the password twice, with a mailing-list box left unticked; its "Continue" creates
 * the account. The registration boxes are named from their labels first. The sign-in and Facebook
 * buttons are never clicked. `domain` is the store's domain, served at www.
 */
export function americommerceSignup(id: string, name: string, domain: string, category: Category): SignupAdapter {
  return {
    kind: "signup",
    id,
    name,
    startUrl: `https://www.${domain}/store/register.aspx`,
    allowedDomains: [domain],
    category,
    async fill(ctx) {
      const form = ":is(div.panel, div.Register-form):has(#btnRegister)";
      await ctx.cdp.waitFor(`${form} #txtPassword2`, 30_000);
      await ctx.cdp.evaluate(`(Object.entries(${JSON.stringify(NAMES)}).forEach(([id, name]) => document.getElementById(id)?.setAttribute("aria-label", name)), true)`);
      // One page, so there is never a button to advance with.
      // A store's Klaviyo offer pop-up (Haymaker Coffee's) opens over the form: it is closed.
      return fillSteps(ctx, {
        next: /(?!)/,
        submit: /^continue$/i,
        signUp: true,
        questions: QUESTIONS,
        form,
        maxSteps: 2,
        beforePage: async (step) => {
          await closeKlaviyoPopup(step, 3000);
        },
      });
    },
  };
}
