import { withPasswordRule } from "../adapters/kit/password";
import { leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its header search box, which the sign-up panel's form also holds, left empty. */
const QUESTIONS: SiteQuestion[] = [{ id: "search", ask: [/\bsearch\b/], controls: ["text"], answer: () => leave() }];

/**
 * EBTH (Everything But The House, online estate sales), on its own site: its sign-up page
 * (/users/sign_up) holds the sign-up form (email and a password) in the page, and again in a
 * panel over it, which a run closes as a pop-up; "Sign Me Up!" creates the account. The form lists
 * its password rule, "At least 11 characters in length", so a shorter saved password is never
 * typed: the first saved one of 11 or more characters is, else the box goes to the user.
 */
export default {
  kind: "signup",
  id: "ebth-signup",
  name: "EBTH (Everything But The House)",
  startUrl: "https://www.ebth.com/users/sign_up",
  allowedDomains: ["ebth.com"],
  // Seen in a real run: "Sign Me Up!" leads to a verification code, expected by email and read from Gmail.
  emailed: { from: ["ebth.com"] },
  category: "retail-general",
  async fill(ctx) {
    // The page's own form, not the panel's copy.
    const form = "div.layout > form#sign_up_form";
    await ctx.cdp.waitFor(form, 30_000);
    const run = withPasswordRule(ctx, /^.{11,}$/, "EBTH takes only passwords of 11 or more characters");
    // One page, so there is never a button to advance with.
    return fillSteps(run, { next: /(?!)/, submit: /^sign me up!?$/i, signUp: true, form, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
