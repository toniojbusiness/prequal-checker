import { leave, type SiteQuestion } from "../adapters/questions";
import { withPasswordRule } from "../adapters/kit/password";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its password boxes take 8 or more characters (their minlength). */
const PASSWORD_RULE = /^.{8,}$/;

/**
 * "Are you registering as a store?" stays at the site's "No"; its hidden "Reference code" and
 * "Alternate channel" boxes are traps a person never fills.
 */
const QUESTIONS: SiteQuestion[] = [
  { id: "store", ask: [/registering as a store/i, /\bregistration-store\b/], controls: ["radio"], answer: () => leave() },
  { id: "trap", ask: [/^reference code$/i, /^alternate channel$/i, /\breference_code\b/, /\balt_channel\b/], controls: ["text"], answer: () => leave() },
];

/**
 * Its "Verify your email" step: six boxes side by side, one digit each, that set no length, so
 * the run would type the whole code into the first.
 */
const CODE = {
  text: /\benter the 6-digit code\b/i,
  selector: "div:has(> input:nth-of-type(6)):not(:has(> input:nth-of-type(7))) > input",
  what: "the code it emailed you",
  emailed: true,
};

/**
 * Bicycle Blue Book (used-bike values and marketplace), its free account: /register/user's
 * "Create an Account" form asks first and last name, the email, a username (the profile's), the
 * password twice and whether you register as a store, with a marketing box left unticked;
 * "Create Account" creates the account, and the site then emails a code, typed in from Gmail.
 */
export default {
  kind: "signup",
  id: "bicyclebluebook-signup",
  name: "Bicycle Blue Book",
  startUrl: "https://www.bicyclebluebook.com/register/user",
  allowedDomains: ["bicyclebluebook.com"],
  category: "retail-sports",
  // Its code, from its own domain.
  emailed: { from: ["bicyclebluebook.com"], confirm: /^verify email$/i },
  async fill(ctx) {
    const form = "form:has(#registration-password-confirmation)";
    await ctx.cdp.waitFor(`${form} #registration-password-confirmation`, 30_000);
    const run = withPasswordRule(ctx, PASSWORD_RULE, "Bicycle Blue Book takes only passwords of 8 or more characters");
    // One page, so there is never a button to advance with.
    return fillSteps(run, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, maxSteps: 3, questions: QUESTIONS, blockers: [CODE] });
  },
} satisfies SignupAdapter;
