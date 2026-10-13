import { choice, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its title (Mr, Mrs, Other), answered with the profile's own. */
const QUESTIONS: SiteQuestion[] = [{ id: "title", ask: [/\btitle\b|\bprefix\b|\bgender\b/], controls: ["radio", "select"], answer: (p) => choice(new RegExp(`^${p.namePrefix.replace(/\.$/, "")}\\.?$`, "i")) }];

/** Messika (fine jewelry), on its own US store: its register page asks a title, the name, birth date, email twice and password twice, with a required terms box (ticked) and a newsletter box (left unticked); "Create an Account" creates the account. */
export default {
  kind: "signup",
  id: "messika-signup",
  name: "Messika",
  startUrl: "https://www.messika.com/us_en/auth/register",
  allowedDomains: ["messika.com"],
  category: "retail-jewelry",
  async fill(ctx) {
    const form = 'form:has(input[type="password"])';
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create an account$/i, signUp: true, form, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
