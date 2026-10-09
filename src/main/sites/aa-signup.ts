import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Page-side: the page's buttons are <adc-button> web components whose inner <button> shows its
 * host's text through a slot, so the button itself reads as empty. Each inner button is named
 * after its host's text, now and on any button drawn later. Nothing changes for the page.
 */
const NAME_BUTTONS = `document.querySelectorAll("adc-button").forEach(host => {
  const button = host.shadowRoot?.querySelector("button");
  const name = host.textContent.trim().replace(/\\s+/g, " ");
  if (button && name && !button.getAttribute("aria-label")) button.setAttribute("aria-label", name);
})`;

/**
 * American Airlines' "Create your AAdvantage account" page (aa.com/web/loyalty/profile/enrollment)
 * is one form, not inside a <form>: first, optional middle and last name, an optional suffix,
 * date of birth and gender; the address (country, two lines, city, a state list a US address
 * adds, and postal code); the email twice, phone type, the phone's country code and number; and
 * an unticked "Email AAdvantage promotions" box (left). There is no password: AAdvantage members
 * sign in with a code AA sends to the email or phone. "Create account" creates the account and
 * agrees to the AAdvantage terms; there is no terms box, and nothing is sent before it. A known
 * email or name gets "An account with this detail already exists." The create button is a web
 * component (see NAME_BUTTONS). No bot check showed on 2 loads.
 */
export default {
  kind: "signup",
  id: "aa-signup",
  name: "American Airlines AAdvantage",
  startUrl: "https://www.aa.com/web/loyalty/profile/enrollment",
  allowedDomains: ["aa.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('adc-button[type="submit"]', 20_000);
    // One page: "Create account" creates the account.
    return fillSteps(ctx, {
      next: /(?!)/,
      submit: /^create account$/i,
      signUp: true,
      existingAccount: /\ban account with this detail already exists\b/i,
      maxSteps: 2,
      beforePage: ({ cdp }) => cdp.evaluate<void>(NAME_BUTTONS),
    });
  },
} satisfies SignupAdapter;
