import { closeKlaviyoPopup } from "../adapters/kit/popups";
import { leave, text, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Oova (at-home hormone and fertility tracking; the account is free, kits are paid), on Webflow's
 * user accounts: the sign-up form asks the email, the name and a password of 8 or more characters,
 * with a required privacy-and-terms box, ticked, and a marketing-emails box left unticked. "Sign
 * Up" creates the account, and Webflow emails a link to verify it, opened from Gmail.
 */
/**
 * Its name box carries no label the scan reads, only Webflow's id. Its terms box sits under the
 * fixed navbar, where no click reaches it, so it is ticked on the box itself before the fill.
 */
const QUESTIONS: SiteQuestion[] = [
  { id: "fullName", ask: [/wf-sign-up-name/], controls: ["text"], answer: (p) => text(`${p.firstName} ${p.lastName}`) },
  { id: "termsAgreement", ask: [/^by creating an account, i agree to this website/], controls: ["checkbox"], answer: () => leave() },
];

/** Ticks the required privacy-and-terms box, as its label would. */
const TICK_TERMS = `(() => { const box = document.getElementById("wf-sign-up-accept-privacy"); if (box && !box.checked) box.click(); return !!box?.checked; })()`;

export default {
  kind: "signup",
  id: "oova-signup",
  name: "Oova",
  startUrl: "https://www.oova.life/sign-up",
  allowedDomains: ["oova.life"],
  emailed: { from: ["oova.life", "webflow.com"], link: "oova.life" },
  category: "health",
  async fill(ctx) {
    const form = 'form[data-wf-user-form-type="signup"]';
    await ctx.cdp.waitFor(`${form} input[type="password"]`, 30_000);
    // Klaviyo's offer pop-up covers the form once it opens.
    await closeKlaviyoPopup(ctx, 6000);
    if (await ctx.cdp.evaluate<boolean>(TICK_TERMS)) ctx.log("Ticked the required privacy policy and terms of service box");
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, form, maxSteps: 2, questions: QUESTIONS });
  },
} satisfies SignupAdapter;
