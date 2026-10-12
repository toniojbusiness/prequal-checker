import { declineCookies, type CookieBanner } from "../../adapters/kit/cookieBanner";
import { clickLink } from "../../adapters/kit/links";
import { choice, type SiteQuestion } from "../../adapters/questions";
import { waitForBox } from "../../adapters/kit/signupSteps";
import { fillSteps } from "../../adapters/stepFiller";
import type { SignupAdapter } from "../../adapters/types";

/** A Yes/No marketing question some of their sign-up pages ask first: No. */
const QUESTIONS: SiteQuestion[] = [{ id: "marketingChoice", ask: [/\b(yes|no)\b.*\b(news|offers|emails?|marketing|updates)\b|\b(news|offers|emails?|marketing|updates)\b.*\b(yes|no)\b/i], controls: ["radio"], answer: () => choice(/^no\b/i) }];

export interface AspenwareStore {
  /** Its cookie dialog, where declineCookies' common wording doesn't answer it. */
  cookies?: CookieBanner;
  /**
   * The store signs in through Aspenware Identity rather than Auth0 (Telluride, Saddleback): its
   * "Create an account" opens one form (email, name, birth date, an optional phone, ZIP, the
   * password twice) whose "CREATE" creates the account.
   */
  identity?: boolean;
}

/**
 * Ski resorts' online stores on Aspenware, each signing in through the resort's own Auth0 tenant
 * (a separate account per resort): the store's /login opens the tenant's sign-in, whose "Create
 * account" opens "Create an account": the email first (Continue, at /u/signup/identifier), then
 * the password, whose Continue creates the free account. A page that asks both at once is one
 * step, the same Continue creating it.
 */
export function aspenwareSignup(id: string, name: string, storeUrl: string, domains: string[], store: AspenwareStore = {}): SignupAdapter {
  return {
    kind: "signup",
    id,
    name,
    startUrl: storeUrl,
    allowedDomains: domains,
    category: "travel",
    async fill(ctx) {
      await declineCookies(ctx.cdp, store.cookies);
      if (store.identity) {
        await clickLink(ctx.cdp, /^create an account$/i, 30_000);
        await waitForBox(ctx, /e-?mail/i);
        return fillSteps(ctx, { next: /(?!)/, submit: /^create$/i, signUp: true, maxSteps: 2 });
      }
      await clickLink(ctx.cdp, /^create account$/i, 30_000);
      await waitForBox(ctx, /e-?mail/i);
      return fillSteps(ctx, { next: /^continue$/i, nextOnlyAt: /\/u\/signup\/identifier/, submit: /^continue$/i, signUp: true, questions: QUESTIONS, maxSteps: 4 });
    },
  };
}
