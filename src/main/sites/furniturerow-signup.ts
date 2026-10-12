import { text, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Its username box is labelled "*Username:", which the global username wording misses for its
 * leading "*": the profile's saved username, or, without one, a question for the user.
 */
const QUESTIONS: SiteQuestion[] = [{ id: "username", ask: [/^\* ?username\b/], controls: ["text"], answer: (p) => (p.username ? text(p.username) : null) }];

/**
 * Furniture Row's own site: first and last name, email, a username, password and an email-list box,
 * unticked; "Create Account" makes it.
 */
export default {
  kind: "signup",
  id: "furniturerow-signup",
  name: "Furniture Row",
  startUrl: "https://www.furniturerow.com/register",
  allowedDomains: ["furniturerow.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('input#login', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, {
      next: /(?!)/,
      submit: /^create account$/i,
      signUp: true,
      questions: QUESTIONS,
      // A Digioh offer lightbox (an iframe over the page) can cover the email-list box: taken away,
      // as closing it from inside its frame would be.
      beforePage: async ({ cdp }) => {
        await cdp.evaluate(`(() => { document.querySelectorAll('[id^="lightbox-"][class*="lightbox"], [id^="lightbox-parent"], iframe[id^="lightbox-iframe"]').forEach((e) => e.remove()); return true; })()`);
      },
      form: "form:has(input#login)",
      maxSteps: 2,
    });
  },
} satisfies SignupAdapter;
