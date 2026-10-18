import { leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its display name is optional and left empty. */
const QUESTIONS: SiteQuestion[] = [{ id: "displayName", ask: [/^display name\b/, /\btxtdisplayname\b/], controls: ["text"], answer: () => leave() }];

/**
 * Jack's Bicycle & Fitness (a bike shop, Dearborn, Michigan), on AmeriCommerce: first and last
 * name, a company, the email, an optional display name (left empty), the password twice, the
 * address (country United States), city, state, ZIP and phone (no code is texted), its boxes
 * labelled for the filler; "Continue" makes the account.
 */
export default {
  kind: "signup",
  id: "jacks-bicycle-signup",
  name: "Jack's Bicycle & Fitness",
  startUrl: "https://www.jacksbikes.com/store/register.aspx",
  allowedDomains: ["jacksbikes.com"],
  category: "retail-sports",
  async fill(ctx) {
    await ctx.cdp.waitFor("input#txtPassword2", 30_000);
    // Its labels sit beside the boxes without naming them.
    await ctx.cdp.evaluate(`[["txtFirstName", "First name"], ["txtLastName", "Last name"], ["txtCompany", "Company"], ["txtEmail", "Email address"], ["txtDisplayName", "Display name"], ["txtPassword1", "Password"], ["txtPassword2", "Confirm password"], ["txtAddress1", "Address line 1"], ["txtAddress2", "Address line 2"], ["txtCity", "City"], ["txtState", "State"], ["txtZipCode", "ZIP code"], ["ddCountrySelect", "Country"], ["txtPhone", "Phone number"]].forEach(([id, words]) => document.getElementById(id)?.setAttribute("aria-label", words))`);
    // One page: its "Continue" makes the account.
    return fillSteps(ctx, { next: /(?!)/, submit: /^continue$/i, signUp: true, questions: QUESTIONS, form: "form#MainForm", maxSteps: 2 });
  },
} satisfies SignupAdapter;
