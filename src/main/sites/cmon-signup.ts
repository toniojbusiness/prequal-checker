import { text, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its "Full name" box (name="username"; its label points at another id, so its placeholder names it). */
const QUESTIONS: SiteQuestion[] = [{ id: "fullName", ask: [/\bfull name\b/], controls: ["text"], answer: (p) => text(`${p.firstName} ${p.lastName}`) }];

/**
 * CMON (board and miniatures game publisher: Zombicide, Blood Rage), its WordPress store account:
 * /registration/'s "Create a store account" asks the full name (see QUESTIONS), the email and the
 * password twice, with the required "Accept Terms & Conditions, Privacy Policy and Cookies Policy"
 * box, ticked; "Create account" creates the account. The page holds the form twice (one per
 * layout), so the run takes the one on screen.
 */
export default {
  kind: "signup",
  id: "cmon-signup",
  name: "CMON",
  startUrl: "https://www.cmon.com/registration/",
  allowedDomains: ["cmon.com"],
  category: "retail-hobbies",
  async fill(ctx) {
    await ctx.cdp.waitFor("input#user_confirm_password", 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
