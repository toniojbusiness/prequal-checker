import { leave, text, type SiteQuestion } from "../adapters/questions";
import { clickButtonIfShown } from "../adapters/kit/popups";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its display name is the profile's first name; its hidden trap boxes stay empty. */
const QUESTIONS: SiteQuestion[] = [
  { id: "displayName", ask: [/^display name\b/, /\bfullname\b/], controls: ["text"], answer: (p) => text(p.firstName) },
  { id: "trap", ask: [/\bsnaptcha\b/, /^website$/, /\bfakeusernameremembered\b/], controls: ["text"], answer: () => leave() },
];

/**
 * Planespotters.net (aviation photo and fleet database), its free account: /user/signup asks a
 * display name (the profile's first name), the email and a password, with a required terms box,
 * ticked; "Sign up" creates the account. Its two hidden boxes ("snaptcha" and "website") are traps
 * a person never fills, and the browser-autofill decoys above the form are never typed into. Its
 * Sourcepoint consent dialog is turned down first.
 */
export default {
  kind: "signup",
  id: "planespotters-signup",
  name: "Planespotters.net",
  startUrl: "https://www.planespotters.net/user/signup",
  // Its Sourcepoint consent dialog is drawn in a frame from privacy-mgmt.com.
  allowedDomains: ["planespotters.net", "privacy-mgmt.com"],
  category: "entertainment",
  async fill(ctx) {
    const form = "form#form_signup";
    await ctx.cdp.waitFor(`${form} #password`, 30_000);
    // The consent dialog covers the form: its least-sharing answer, if it shows.
    await clickButtonIfShown(ctx.cdp.inFrame(/privacy-mgmt\.com/), /^(reject( all)?|do not accept|decline( all)?|disagree)$/i, 10_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, form, maxSteps: 2, questions: QUESTIONS });
  },
} satisfies SignupAdapter;
