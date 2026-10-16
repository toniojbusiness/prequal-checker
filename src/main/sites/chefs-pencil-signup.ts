import { leave, text, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its profile display name (the profile's first name), and its "hide my email" and gender, left as they are. */
const QUESTIONS: SiteQuestion[] = [
  { id: "displayName", ask: [/\bprofile display name\b/i, /\bdisplay name\b/i], controls: ["text"], answer: (p) => text(p.firstName) },
  { id: "hideEmail", ask: [/\bhide my e-?mail\b/i], controls: ["checkbox", "radio"], answer: () => leave() },
  { id: "gender", ask: [/\bgender\b/i], controls: ["radio", "select"], answer: () => leave() },
];

/**
 * Chef's Pencil (a food and cooking publication, free member profile), on WordPress with Ultimate
 * Member: its register form asks a username (the profile's), the email, the password twice and a
 * profile display name; "Register" creates the account.
 */
export default {
  kind: "signup",
  id: "chefs-pencil-signup",
  name: "Chef's Pencil",
  startUrl: "https://www.chefspencil.com/profile/register/",
  allowedDomains: ["chefspencil.com"],
  category: "entertainment",
  async fill(ctx) {
    await ctx.cdp.waitFor('input[name^="user_pass_confirm"]', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
