import { choice, leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Its birth date's three lists, named birthDateM, birthDateD and birthDateY, which the global birth
 * questions don't read; and the header's search box, which no form keeps out, left empty.
 */
const QUESTIONS: SiteQuestion[] = [
  { id: "birthMonth", ask: [/\bbirthdatem\b/], controls: ["select"], answer: (p) => choice(new RegExp(`^0?${Number(p.dateOfBirth.slice(5, 7))}$`)) },
  { id: "birthDay", ask: [/\bbirthdated\b/], controls: ["select"], answer: (p) => choice(new RegExp(`^0?${Number(p.dateOfBirth.slice(8, 10))}$`)) },
  { id: "birthYear", ask: [/\bbirthdatey\b/], controls: ["select"], answer: (p) => choice(new RegExp(`^${p.dateOfBirth.slice(0, 4)}$`)) },
  { id: "search", ask: [/\bsearchtoptext\b/], controls: ["text"], answer: () => leave() },
];

/** SamsBeauty (wigs and hair), on its own site: its member-join page asks the email as the member ID, the password twice, the name and a birth date, with a privacy-policy box (ticked) and a news box (left unticked); "Register" creates the account; none of it sits in a form. */
export default {
  kind: "signup",
  id: "samsbeauty-signup",
  name: "SamsBeauty",
  startUrl: "https://www.samsbeauty.com/service/account/MemberJoin.beauty",
  allowedDomains: ["samsbeauty.com"],
  category: "retail-beauty",
  async fill(ctx) {
    await ctx.cdp.waitFor('input[type="password"]', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
