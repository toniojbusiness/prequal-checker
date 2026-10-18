import { leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its optional display name is left empty. */
const QUESTIONS: SiteQuestion[] = [{ id: "displayName", ask: [/^display name\b/, /\btxtdisplayname\b/], controls: ["text"], answer: () => leave() }];

/**
 * Oregon Art Supply (art supplies, bookbinding tools and classes, Eugene, Oregon), on
 * AmeriCommerce: first and last name, email, an optional display name, the password twice and a
 * mailing-list box, unticked if the site ticks it; "Continue" makes the account.
 */
export default {
  kind: "signup",
  id: "oregon-art-supply-signup",
  name: "Oregon Art Supply",
  startUrl: "https://www.oregonartsupply.com/store/register.aspx",
  allowedDomains: ["oregonartsupply.com"],
  category: "retail-hobbies",
  async fill(ctx) {
    await ctx.cdp.waitFor("input#txtPassword2", 30_000);
    // One page: its "Continue" makes the account.
    return fillSteps(ctx, { next: /(?!)/, submit: /^continue$/i, signUp: true, questions: QUESTIONS, form: "form#MainForm", maxSteps: 2 });
  },
} satisfies SignupAdapter;
