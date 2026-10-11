import { fillSteps } from "../../adapters/stepFiller";
import type { SignupAdapter } from "../../adapters/types";

/** True when the create panel's first-name box shows; in a narrow window the panel starts folded. */
const PANEL_OPEN = `(() => { const box = document.getElementById("main:txtFirstNameNew"); return !!box && box.getClientRects().length > 0; })()`;

/**
 * Weyco Group's brands (Florsheim, Bogs, Stacy Adams) share one JSF storefront but not accounts.
 * Its account page is one <form id="main"> for the whole page: the sign-in boxes, the
 * "Create Account" panel (first and last name, email, an optional phone on some brands, "Create
 * Password", an optional birthday month) and the footer's email and text-alert sign-ups. The run
 * keeps to the panel, #createAccount, opening it by its "Create Account" heading where a narrow
 * window folds it, and its own button (`submit`: "Submit" or "Continue") creates the account; the
 * footer's "Sign Up" joins the mailing list and is never clicked. The page's invisible reCAPTCHA
 * runs only for its sign-in.
 */
export function weycoSignup(id: string, name: string, domain: string, submit: RegExp): SignupAdapter {
  return {
    kind: "signup",
    id,
    name,
    startUrl: `https://www.${domain}/shop/customers/accountLogin.html`,
    allowedDomains: [domain],
    async fill(ctx) {
      const { cdp } = ctx;
      const form = "#createAccount";
      await cdp.waitFor(form, 30_000);
      if (!(await cdp.evaluate<boolean>(PANEL_OPEN))) await cdp.click(`${form} h3.trigger`);
      await cdp.waitFor(`${form} input[name="main:txtFirstNameNew"]`, 15_000);
      // One panel, so there is never a button to advance with.
      return fillSteps(ctx, { next: /(?!)/, submit, signUp: true, form, maxSteps: 2 });
    },
  };
}
