import { sfccSignup } from "./families/sfcc";

/**
 * Maison Margiela runs a Salesforce Commerce Cloud store (US), its create form beside the sign-in
 * one. A pop-up of its own (div.mm-popup) covers the form at first and is set aside.
 */
export default {
  ...sfccSignup("maisonmargiela-signup", "Maison Margiela", "https://www.maisonmargiela.com/en-us/signup", {
    async prepare(ctx) {
      await ctx.cdp.evaluate(`document.querySelectorAll(".mm-popup-overlay, .mm-popup").forEach(e => e.classList.remove("-show"))`);
    },
  }),
  category: "retail-apparel",
};
