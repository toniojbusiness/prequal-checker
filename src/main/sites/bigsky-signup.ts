import { declineCookies } from "../adapters/kit/cookieBanner";
import { clickLink } from "../adapters/kit/links";
import { choice, type SiteQuestion } from "../adapters/questions";
import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its Yes/No marketing question: No. */
const QUESTIONS: SiteQuestion[] = [{ id: "marketingChoice", ask: [/\b(yes|no)\b.*\b(news|offers|emails?|marketing)\b|\b(news|offers|emails?|marketing)\b.*\b(yes|no)\b/i], controls: ["radio"], answer: () => choice(/^no\b/i) }];

/**
 * Big Sky Resort, on Boyne Resorts' sign-in (auth.boyneresorts.com; one Boyne account for Big Sky,
 * Boyne Mountain, Sunday River, Sugarloaf, Loon and the rest): the store's "Sign In" opens it,
 * whose "Create account" takes a marketing Yes/No (No) and the email first (Continue), then the
 * password step, whose Continue creates the free account.
 */
export default {
  kind: "signup",
  id: "bigsky-signup",
  name: "Big Sky Resort (Boyne Resorts account)",
  startUrl: "https://shop.bigskyresort.com/login",
  allowedDomains: ["bigskyresort.com", "boyneresorts.com"],
  category: "travel",
  platform: "boyne",
  async fill(ctx) {
    await declineCookies(ctx.cdp, { reject: /^reject all but strictly necessary cookies$/i });
    await clickLink(ctx.cdp, /^create account$/i, 30_000);
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /^continue$/i, nextOnlyAt: /\/u\/signup\/identifier/, submit: /^continue$/i, signUp: true, questions: QUESTIONS, maxSteps: 4 });
  },
} satisfies SignupAdapter;
