import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Brainscape (flashcards and study), on its own site. Its sign-up form opens on "Continue With
 * E-mail" (pressed first), then asks first and last name, email and password; "Create
 * account" makes the free account. Pro is optional and paid.
 */
export default {
  kind: "signup",
  id: "brainscape-signup",
  name: "Brainscape",
  startUrl: "https://www.brainscape.com/sign-up",
  allowedDomains: ["brainscape.com"],
  category: "education",
  async fill(ctx) {
    const form = "form#sign-up-form";
    await ctx.cdp.click(`${form} button.show-fields-button`, 30_000);
    await ctx.cdp.waitFor(`${form} input#password`, 15_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
