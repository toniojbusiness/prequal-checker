import { QUESTIONS as GLOBAL_QUESTIONS, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** The account form, not the hidden copy of it in the header's sign-up drawer, which comes first. */
const FORM = "form#form-validate:not(.form-validate-mini)";

/** The "MONTH OF BIRTH" dropdown, whose label is tied to nothing, by its name. */
const QUESTIONS: SiteQuestion[] = [
  { ...GLOBAL_QUESTIONS.find((q) => q.id === "birthMonth")!, ask: [/only-month-dob-option/], controls: ["select"] },
];

/**
 * IL MAKIAGE (Oddity, on Magento, not Shopify) has one create-account form: first and last name,
 * email, password twice, month of birth, phone, and a required box, ending in "Create an account".
 * That box reads "By checking this box and clicking the button below, I agree to receive email
 * marketing from IL MAKIAGE at my email address above and to the Terms and Privacy Policy": the
 * account can't be made without agreeing to the marketing emails. Its newsletter box comes
 * ticked and is hidden, so it stays ticked. The page carries a hidden copy of the form, with the
 * same ids, ahead of the real one, so the real form's labels point at the copy's boxes and the
 * scan can't see the terms box: the run ticks it itself, as the global terms question would.
 * The footer's newsletter has its own email box and "Agree and Submit" button, so the scan is
 * kept to the account form. Cloudflare sometimes shows its "verify you are human" check before
 * the page, which goes to the user.
 */
export default {
  kind: "signup",
  id: "ilmakiage-signup",
  name: "IL MAKIAGE",
  startUrl: "https://www.ilmakiage.com/customer/account/create/",
  allowedDomains: ["ilmakiage.com"],
  fill(ctx) {
    let askedForTerms = false;
    return fillSteps(ctx, {
      // One page, so there is never a button to advance with.
      next: /(?!)/,
      submit: /^create an account$/i,
      signUp: true,
      form: FORM,
      questions: QUESTIONS,
      maxSteps: 2,
      beforePage: async ({ cdp, profile, handOff }) => {
        const box = `[...document.querySelectorAll(${JSON.stringify(FORM)})].find(f => f.getClientRects().length)?.querySelector("#termsUse")`;
        if (await cdp.evaluate<boolean>(`!!${box} && !${box}.checked`)) {
          if (profile.agreeToTerms === "yes") await cdp.evaluate(`void ${box}.click()`);
          else if (!askedForTerms) {
            askedForTerms = true;
            await handOff("The form's last box agrees to IL MAKIAGE's terms and to its marketing emails. Tick it in the panel if you agree, then click Continue in the sidebar.");
          }
        }
      },
    });
  },
} satisfies SignupAdapter;
