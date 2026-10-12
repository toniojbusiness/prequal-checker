import { clickIfShown } from "../adapters/kit/popups";
import { check, type SiteQuestion } from "../adapters/questions";
import { clickButton, fillSteps } from "../adapters/stepFiller";
import type { AdapterContext, SignupAdapter } from "../adapters/types";

/**
 * Its required privacy box ("... I expressly consent to the processing of my personal data"),
 * which no global question reads: ticked, as the create button waits for it ("Privacy Policy is a
 * required field"). Its newsletter box, worded alike, is left unticked.
 */
const QUESTIONS: SiteQuestion[] = [{ id: "termsAgreement", ask: [/privacy policy statement, i expressly consent to the processing of my/i], controls: ["checkbox"], answer: () => check() }];

/** Closes Pal Zileri's promotion dialog, if one shows. */
const closePromotion = (ctx: AdapterContext) => async () => {
  if (!(await ctx.cdp.evaluate<boolean>(`!!document.querySelector(".MuiDialog-container")`))) return;
  if (!(await clickIfShown(ctx.cdp, '.MuiDialog-container button[aria-label*="close" i]', 1000))) await ctx.cdp.press("Escape");
  await ctx.cdp.sleep(500);
};

/**
 * Pal Zileri's own US site: its sign-in page's "Register" tab shows the register form (first and
 * last name, email, password twice, a privacy box and a newsletter box, unticked); "Register"
 * makes the account.
 */
export default {
  kind: "signup",
  id: "palzileri-signup",
  name: "Pal Zileri",
  startUrl: "https://www.palzileri.com/us/login/",
  allowedDomains: ["palzileri.com"],
  async fill(ctx) {
    // The register form shows on its "Register" tab, beside "Sign In".
    await ctx.cdp.waitFor('input[type="password"]', 30_000);
    await clickButton(ctx.cdp, /^register$/i);
    await ctx.cdp.waitFor('input#passwordConfirm', 30_000);
    // A promotion dialog (MUI's) opens a few seconds in and takes the keyboard focus from the form:
    // closed by its close button, else Escape, before the form is filled.
    await ctx.cdp.waitFor(".MuiDialog-container", 8000).then(closePromotion(ctx), () => undefined);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form: 'form:has(input#passwordConfirm)', questions: QUESTIONS, beforePage: closePromotion(ctx), maxSteps: 2 });
  },
} satisfies SignupAdapter;
