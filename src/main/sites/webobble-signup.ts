import { withPasswordRule } from "../adapters/kit/password";
import { choice, leave, QUESTIONS as GLOBAL_QUESTIONS, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its password box holds 16 characters. */
const PASSWORD_RULE = /^.{1,16}$/;

/**
 * Its mailing-list Subscribe or Unsubscribe is answered Unsubscribe; its optional company, tax ID and
 * comment are left empty. Its street box's label is a script, so it is told by its name.
 */
const QUESTIONS: SiteQuestion[] = [
  { ...GLOBAL_QUESTIONS.find((q) => q.id === "addressLine1")!, ask: [/\bshipping_address\b(?!2)/] },
  { id: "marketingChoice", ask: [/\bsubscribe\b/], controls: ["radio"], answer: () => choice(/^unsubscribe$/i) },
  { id: "company", ask: [/\bcompany\b/], controls: ["text"], answer: () => leave() },
  { id: "taxId", ask: [/\btax id\b/, /\btax_id\b/], controls: ["text"], answer: () => leave() },
  { id: "comments", ask: [/\bcomments?\b/], controls: ["text"], answer: () => leave() },
];

/**
 * WeBobble (The Bobble Place) (custom bobbleheads), on its own store: email, one password, then the shipping name, address and
 * phone; "Register" makes the account.
 */
export default {
  kind: "signup",
  id: "webobble-signup",
  name: "WeBobble (The Bobble Place)",
  startUrl: "https://www.webobble.com/register.asp",
  allowedDomains: ["webobble.com"],
  category: "retail-hobbies",
  async fill(ctx) {
    const form = "form#registrationform";
    await ctx.cdp.waitFor(`${form} input[name="pass"]`, 30_000);
    const run = withPasswordRule(ctx, PASSWORD_RULE, "WeBobble (The Bobble Place) takes only passwords of up to 16 characters");
    // One page, so there is never a button to advance with.
    return fillSteps(run, { next: /(?!)/, submit: /^register$/i, signUp: true, questions: QUESTIONS, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
