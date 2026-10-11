import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Etsy's Continue (now "Create account") is a web component (<clg-button>): its wording sits outside the button inside
 * it, which reads as having no text. The inner button is labelled with the wording, so the run
 * can tell it apart. Safe to run on every step.
 */
const LABEL_CONTINUE = `void document.querySelectorAll("clg-button[data-join-neu-button]").forEach(host => {
  const button = host.shadowRoot?.querySelector("button");
  if (button && !button.getAttribute("aria-label")) button.setAttribute("aria-label", host.textContent.trim());
})`;

/**
 * Etsy's "Create your account" page ("Welcome, let's get your account set up" since October 2026) is
 * one form: email, first name and password, ending in "Continue" (now "Create account"), which
 * posts the account details. Etsy then confirms the email with a code it
 * emails, and can ask for a phone number to confirm by text, which can be skipped: both go to
 * the user, the emailed code once Gmail has tried to type it from the email (see
 * SignupAdapter.emailed). The page says "By continuing, you agree to our Terms of Use and Privacy Policy":
 * there is no terms box. Etsy's bot check (DataDome's CAPTCHA) replaced the page on 1 of 5
 * loads, and the button runs an invisible reCAPTCHA, which can raise a challenge: both go to
 * the user too.
 */
export default {
  kind: "signup",
  id: "etsy-signup",
  name: "Etsy",
  startUrl: "https://www.etsy.com/join",
  allowedDomains: ["etsy.com"],
  emailed: { from: ["etsy.com"] },
  fill: (ctx) =>
    // One page, so there is never a button to advance with.
    fillSteps(ctx, {
      next: /(?!)/,
      submit: /^(continue|create account)$/i,
      signUp: true,
      form: "#join-neu-form",
      blockers: [
        { selector: "[data-access-gateway-email-confirmation]", what: "the code Etsy emailed you", emailed: true },
        { selector: "[data-access-gateway-phone-confirmation]", what: "the code Etsy texted you" },
        { selector: "[data-access-gateway-phone-input]", what: "a phone number to confirm (or skip that step)" },
      ],
      beforePage: async ({ cdp }) => {
        await cdp.evaluate(LABEL_CONTINUE);
      },
      maxSteps: 2,
    }),
} satisfies SignupAdapter;
