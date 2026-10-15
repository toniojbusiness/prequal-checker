import { text, type SiteQuestion } from "../adapters/questions";
import { clickIfShown } from "../adapters/kit/popups";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its "Full name" box (name="username"; its label points at another id, so its placeholder names it). */
const QUESTIONS: SiteQuestion[] = [{ id: "fullName", ask: [/\bfull name\b/], controls: ["text"], answer: (p) => text(`${p.firstName} ${p.lastName}`) }];

/**
 * The page holds the create form twice (one per layout); the one on screen is marked so the run
 * keeps to it, and never to the footer's newsletter box.
 */
const MARK_SHOWN_FORM = `(() => {
  const shown = [...document.querySelectorAll("form:has(#user_confirm_password)")].find((f) => f.offsetParent !== null);
  if (shown) shown.setAttribute("data-pq-form", "");
  return !!shown;
})()`;

/**
 * Its Cookiebot dialog covers the form and offers only "Allow selection" (every category switched
 * on) and "Allow all cookies", so it is answered through Cookiebot's own API with the necessary
 * cookies alone, once it shows.
 */
const COOKIEBOT_SHOWN = `!!document.querySelector("#CybotCookiebotDialog") && getComputedStyle(document.querySelector("#CybotCookiebotDialog")).display !== "none"`;
const NECESSARY_ONLY = `(() => {
  if (!(${COOKIEBOT_SHOWN}) || typeof window.Cookiebot?.submitCustomConsent !== "function") return false;
  window.Cookiebot.submitCustomConsent(false, false, false);
  return true;
})()`;

/**
 * CMON (board and miniatures game publisher: Zombicide, Blood Rage), its WordPress store account:
 * /registration/'s "Create a store account" asks the full name (see QUESTIONS), the email and the
 * password twice, with the required "Accept Terms & Conditions, Privacy Policy and Cookies Policy"
 * box, ticked; "Create account" creates the account (see MARK_SHOWN_FORM). Focusing the footer's
 * newsletter box opens a newsletter overlay, closed if it shows. Its cookie dialog is answered
 * with the necessary cookies alone (see NECESSARY_ONLY).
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
    // The dialog shows a few seconds after the form, or not at all once answered.
    await ctx.cdp.waitUntil(COOKIEBOT_SHOWN, 15_000).catch(() => undefined);
    await ctx.cdp.evaluate(NECESSARY_ONLY);
    await ctx.cdp.waitUntil(MARK_SHOWN_FORM, 15_000);
    const form = "form[data-pq-form]";
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, {
      next: /(?!)/,
      submit: /^create account$/i,
      signUp: true,
      form,
      questions: QUESTIONS,
      maxSteps: 2,
      beforePage: async ({ cdp }) => {
        await cdp.evaluate(NECESSARY_ONLY);
        await clickIfShown(cdp, ".btn-close.cmon-newsletter-overlay--close-click-trigger", 1000);
      },
    });
  },
} satisfies SignupAdapter;
