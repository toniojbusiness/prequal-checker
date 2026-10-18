import { withPasswordRule } from "../adapters/kit/password";
import { check, choice, leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Its "OK to email" choice (No already chosen), the addresses' nick names, companies and suites
 * are left as they are; its address type is Residential, and the billing name is copied from the
 * account by its "(Same as account info above)" box.
 */
const QUESTIONS: SiteQuestion[] = [
  { id: "okToEmail", ask: [/\boktoemail\b/, /\bok to email\b/], controls: ["radio"], answer: () => leave() },
  { id: "nickName", ask: [/^nick ?name\b/, /\bnickname\b/], controls: ["text"], answer: () => leave() },
  { id: "company", ask: [/^company\b/], controls: ["text"], answer: () => leave() },
  { id: "suite", ask: [/^suite\b/], controls: ["text"], answer: () => leave() },
  { id: "addressType", ask: [/\baddress type\b/, /\bresidencetype\b/], controls: ["select"], answer: () => choice(/^residential$/i) },
  { id: "billingEqualsAccount", ask: [/\bsame as account info\b/, /\bbillingequalsaccount\b/], controls: ["checkbox"], answer: () => check() },
];

/**
 * Treefrog Treasures (toy soldiers and military miniatures, Rochester, Minnesota), on
 * AspDotNetStorefront: its create-account page asks the name, email, the password twice (8 or more
 * characters with an upper and a lower case letter, a number and a symbol, its rule) and a phone
 * (no code is texted), then the billing and shipping addresses; "Create Account" makes the account.
 * The header's search box is never filled.
 */
export default {
  kind: "signup",
  id: "treefrog-treasures-signup",
  name: "Treefrog Treasures",
  startUrl: "https://www.treefrogtreasures.com/createaccount.aspx?checkout=false",
  allowedDomains: ["treefrogtreasures.com"],
  category: "retail-hobbies",
  async fill(ctx) {
    const form = "form#aspnetForm";
    await ctx.cdp.waitFor(`${form} input#ctl00_PageContent_ctrlAccount_txtPasswordConfirm`, 30_000);
    const run = withPasswordRule(ctx, /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).{8,}$/, "Treefrog Treasures takes only passwords of 8 or more characters with an upper and a lower case letter, a number and a symbol");
    // One page, so there is never a button to advance with.
    return fillSteps(run, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
