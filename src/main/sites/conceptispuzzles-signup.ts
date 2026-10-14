import { check, QUESTIONS as GLOBAL_QUESTIONS, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

const globalQuestion = (id: string) => GLOBAL_QUESTIONS.find((q) => q.id === id)!;

/**
 * The form's labels sit in table cells, so its boxes are known by their names: XML paths
 * ("...member/genealogy/@username", "...text[@name="country"]") and "retype" with a number; its
 * terms box's label isn't tied to it, so it is known by its name, "terms".
 */
const QUESTIONS: SiteQuestion[] = [
  { ...globalQuestion("username"), ask: [/%40username\b/] },
  { ...globalQuestion("country"), ask: [/%22country%22/] },
  // "Retype", the password again, named "retype" and a number.
  { ...globalQuestion("accountPassword"), ask: [/^retype\d*\b/] },
  { id: "termsAgreement", ask: [/^terms\b/], controls: ["checkbox"], answer: () => check() },
];

/**
 * Conceptis Puzzles (logic puzzles: Sudoku, Pic-a-Pix and daily puzzles), on its own ASP.NET site:
 * the "Register" form asks a username, the password twice, the country and the email (see
 * QUESTIONS), with "Keep me logged in" left as it is and "I agree to the Terms of use and Privacy
 * policy", ticked; "Submit" creates the account.
 */
export default {
  kind: "signup",
  id: "conceptispuzzles-signup",
  name: "Conceptis Puzzles",
  startUrl: "https://www.conceptispuzzles.com/index.aspx?uri=member/register&requested=home",
  allowedDomains: ["conceptispuzzles.com"],
  category: "entertainment",
  async fill(ctx) {
    const form = "form.registration";
    await ctx.cdp.waitFor(`${form} input[name="terms"]`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^submit$/i, signUp: true, form, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
