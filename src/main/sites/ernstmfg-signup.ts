import { text, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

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

/** Its "Display Name", which the store requires though it carries no mark: the profile's username. */
const QUESTIONS: SiteQuestion[] = [{ id: "username", ask: [/^display name\b/], controls: ["text"], answer: (p) => (p.username ? text(p.username) : null) }];

/**
 * Ernst Manufacturing (made-in-USA tool organizers, Sandy, Oregon), on a Cart.com storefront
 * (ASP.NET): register.aspx carries a "Secure Sign-in" box and a "Registration" box asking first and
 * last name, the email, a display name (the profile's username; the store requires it) and the
 * password twice, with a mailing-list box left unticked; its "Continue" creates the account. The
 * registration boxes are named from their labels first. The sign-in and Facebook buttons are never
 * clicked.
 */
export default {
  kind: "signup",
  id: "ernstmfg-signup",
  name: "Ernst Manufacturing",
  startUrl: "https://www.ernstmfg.com/store/register.aspx",
  allowedDomains: ["ernstmfg.com"],
  category: "retail-tools",
  async fill(ctx) {
    const form = "div.panel:has(#btnRegister)";
    await ctx.cdp.waitFor(`${form} #txtPassword2`, 30_000);
    await ctx.cdp.evaluate(`(Object.entries(${JSON.stringify(NAMES)}).forEach(([id, name]) => document.getElementById(id)?.setAttribute("aria-label", name)), true)`);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^continue$/i, signUp: true, questions: QUESTIONS, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
