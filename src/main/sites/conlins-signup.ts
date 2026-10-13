import { leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its unlabelled bot-trap boxes, and the footer's email-only sign-up: left as they are. */
const QUESTIONS: SiteQuestion[] = [
  { id: "honeypot", ask: [/\bxexyz(_cb)?\b/], controls: ["text", "checkbox"], answer: () => leave() },
  { id: "newsletterEmail", ask: [/\bemailonlyregistration_emailaddress\b/], controls: ["text"], answer: () => leave() },
];

/**
 * Conlin's Furniture, its own store: its register page asks an email and a password; "Register"
 * creates the account. Its email-list box is left unticked.
 */
export default {
  kind: "signup",
  id: "conlins-signup",
  name: "Conlin's Furniture",
  startUrl: "https://www.conlins.com/account/Register",
  allowedDomains: ["conlins.com"],
  category: "retail-home",
  async fill(ctx) {
    await ctx.cdp.waitFor('input[name="Password"]', 30_000);
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
