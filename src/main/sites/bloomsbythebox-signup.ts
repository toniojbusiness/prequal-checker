import { text, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its boxes' labels are tied to nothing, and their names (txtfn, txtln, pwd, cpwd) say no more. */
const QUESTIONS: SiteQuestion[] = [
  { id: "firstName", ask: [/\btxtfn\b/], controls: ["text"], answer: (p) => text(p.firstName) },
  { id: "lastName", ask: [/\btxtln\b/], controls: ["text"], answer: (p) => text(p.lastName) },
  {
    id: "accountPassword",
    ask: [/\bc?pwd\b/],
    controls: ["text"],
    answer: (p, f) => (p.accountPassword && f.inputType === "password" ? text(p.accountPassword) : null),
  },
];

/**
 * Blooms By The Box (wholesale and DIY wedding flowers), on its own ColdFusion site. Its register
 * page holds, below the sign-in form, the create form: first and last name, email and the password
 * twice; "Create Account" makes the account.
 */
export default {
  kind: "signup",
  id: "bloomsbythebox-signup",
  name: "Blooms By The Box",
  startUrl: "https://www.bloomsbythebox.com/pub/login.cfm?action=register",
  allowedDomains: ["bloomsbythebox.com"],
  category: "retail-home",
  async fill(ctx) {
    const form = "form#reg";
    await ctx.cdp.waitFor(`${form} input[name="cpwd"]`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
