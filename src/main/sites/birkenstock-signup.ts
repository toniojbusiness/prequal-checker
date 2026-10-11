import { choice, leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";
import { declineCookies } from "../adapters/kit/cookieBanner";
import { closeOfferPopup } from "../adapters/kit/overlays";

const QUESTIONS: SiteQuestion[] = [
  // "Ms.", "Mr.", "Mrs.", "Mx." or "No salutation", required. Miss and Dr. aren't offered, so
  // those go to the user.
  {
    id: "namePrefix",
    ask: [/^salutation\b/],
    controls: ["select"],
    answer: (p) => (p.namePrefix === "none" ? choice(/^no salutation$/i) : p.namePrefix ? choice(new RegExp(`^${p.namePrefix}\\.?$`, "i")) : null),
  },
  // The phone's country code, "US (+1)" and nothing else: already chosen.
  { id: "phoneCountry", ask: [/^area\b/], controls: ["select"], answer: () => leave() },
];

/**
 * Birkenstock's login page has a "JOIN NOW" tab beside "LOG IN"; the tab and the form's create
 * button read the same, so the run opens the tab and then reads only the form. It asks for a
 * salutation, first and last name, email, password twice and the required terms box (ticked),
 * then offers optional VIP Rewards, newsletter and texts boxes, left as they are. The phone box
 * shows only once the texts box is ticked, so it stays hidden and empty. An invisible reCAPTCHA
 * guards "JOIN NOW"; a challenge it raises goes to the user. The OneTrust cookie banner is
 * declined and Attentive's text-offers pop-up closed first.
 */
export default {
  kind: "signup",
  id: "birkenstock-signup",
  name: "Birkenstock",
  startUrl: "https://www.birkenstock.com/us/login/",
  allowedDomains: ["birkenstock.com"],
  platform: "sfcc",
  async fill(ctx) {
    await declineCookies(ctx.cdp, { oneTrust: true });
    await closeOfferPopup(ctx);
    await ctx.cdp.click('[data-tau="register_toggle"]', 30_000);
    await ctx.cdp.waitFor("#dwfrm_profile_customer_firstname", 15_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^join now$/i, signUp: true, form: "#dwfrm_profile", questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
