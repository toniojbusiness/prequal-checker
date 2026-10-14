import { withPasswordRule } from "../../adapters/kit/password";
import { clickButtonIfShown } from "../../adapters/kit/popups";
import { fillSteps } from "../../adapters/stepFiller";
import type { Category } from "../../../shared/categories";
import type { SignupAdapter } from "../../adapters/types";

/** Make-A-Store's password rule: 6 or more characters with a lower-case letter, a capital and a digit. */
const PASSWORD_RULE = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).{6,}$/;

/** A store's cookie notice's one button. */
const COOKIE_NOTICE = /^i accept$/i;

export interface MakeAStore {
  /**
   * The store's cookie notice, a dialog over the whole page with only "I Accept" ("By continuing
   * to use this site ... your consent is deemed to be provided"), opens some seconds in (Mezco
   * Toyz's): it is waited for (up to 15 s) and answered before the form is filled and at the start
   * of each step.
   */
  cookieNotice?: boolean;
}

/**
 * Stores on Make-A-Store, each with its own accounts. /register is one form: first and last name,
 * the email twice and the password twice, with a sales and promotions box left unticked; its
 * "Register" creates the account and opens the store's welcome page. The search and footer
 * buttons are never clicked.
 */
export function makeAStoreSignup(id: string, name: string, startUrl: string, category: Category, store: MakeAStore = {}): SignupAdapter {
  const host = new URL(startUrl).hostname;
  const domain = host.split(".").slice(-2).join(".");
  return {
    kind: "signup",
    id,
    name,
    startUrl,
    allowedDomains: [domain],
    category,
    async fill(ctx) {
      const form = "form:has(.register-btn)";
      await ctx.cdp.waitFor(`${form} input[type="password"]`, 30_000);
      if (store.cookieNotice) await clickButtonIfShown(ctx.cdp, COOKIE_NOTICE, 15_000);
      const run = withPasswordRule(ctx, PASSWORD_RULE, `${name} takes only passwords of 6 or more characters with a lower-case letter, a capital and a digit`);
      // One page, so there is never a button to advance with.
      return fillSteps(run, {
        next: /(?!)/,
        submit: /^register$/i,
        signUp: true,
        form,
        maxSteps: 2,
        ...(store.cookieNotice
          ? {
              beforePage: async ({ cdp }) => {
                await clickButtonIfShown(cdp, COOKIE_NOTICE, 500);
              },
            }
          : {}),
      });
    },
  };
}
