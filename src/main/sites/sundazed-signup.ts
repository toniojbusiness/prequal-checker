import { text, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** "Display Name" ("the name that will be shown on your public profile"): the profile's username. */
const QUESTIONS: SiteQuestion[] = [{ id: "username", ask: [/^display name\b/], controls: ["text"], answer: (p) => (p.username ? text(p.username) : null) }];

/**
 * Sundazed Music (reissue record label and store, New York), on its own ASP.NET store:
 * register.aspx's "Register" panel asks first and last name, the email, a display name (see
 * QUESTIONS) and the password twice; "Continue" creates the account. The page is one ASP.NET form,
 * so the run keeps to the register panel; the sign-in panel and the footer's newsletter box are
 * never filled.
 */
export default {
  kind: "signup",
  id: "sundazed-signup",
  name: "Sundazed Music",
  startUrl: "https://sundazed.com/store/register.aspx",
  allowedDomains: ["sundazed.com"],
  category: "entertainment",
  async fill(ctx) {
    const form = ".panel-body:has(#btnRegister)";
    await ctx.cdp.waitFor(`${form} #txtPassword2`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^continue$/i, signUp: true, form, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
