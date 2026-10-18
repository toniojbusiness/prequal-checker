import { text, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its display name, which this store requires: the profile's username, or its first name. */
const QUESTIONS: SiteQuestion[] = [{ id: "displayName", ask: [/^display name\b/, /\btxtdisplayname\b/], controls: ["text"], answer: (p) => text(p.username || p.firstName) }];

/**
 * Oregon Art Supply (art supplies, bookbinding tools and classes, Eugene, Oregon), on
 * AmeriCommerce: first and last name, email, a display name (the profile's username), the password
 * twice (its boxes labelled for the filler) and a mailing-list box, unticked if the site ticks it;
 * "Continue" makes the account.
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
    // Its display name and password boxes have no label of their own.
    await ctx.cdp.evaluate(`[["txtDisplayName", "Display name"], ["txtPassword1", "Password"], ["txtPassword2", "Confirm password"]].forEach(([id, words]) => document.getElementById(id)?.setAttribute("aria-label", words))`);
    // One page: its "Continue" makes the account.
    return fillSteps(ctx, { next: /(?!)/, submit: /^continue$/i, signUp: true, questions: QUESTIONS, form: "form#MainForm", maxSteps: 2 });
  },
} satisfies SignupAdapter;
