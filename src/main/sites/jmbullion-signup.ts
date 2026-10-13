import { declineCookies } from "../adapters/kit/cookieBanner";
import { leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** The footer's newsletter box: left empty. */
const QUESTIONS: SiteQuestion[] = [{ id: "newsletterEmail", ask: [/\bsubscribe_newsletter_email\b/], controls: ["text"], answer: () => leave() }];

/**
 * JM Bullion (precious metals), its own site: its register page (name, email, phone, password
 * twice, its terms box, ticked); "Register" creates the account. Its Cookiebot notice is declined.
 */
export default {
  kind: "signup",
  id: "jmbullion-signup",
  name: "JM Bullion",
  startUrl: "https://www.jmbullion.com/register/",
  allowedDomains: ["jmbullion.com"],
  category: "retail-jewelry",
  async fill(ctx) {
    await declineCookies(ctx.cdp, { timeoutMs: 5000 });
    await ctx.cdp.waitFor('input[type="password"]', 30_000);
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
