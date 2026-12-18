import { leave, type SiteQuestion } from "../../adapters/questions";
import { fillSteps } from "../../adapters/stepFiller";
import type { Category } from "../../../shared/categories";
import type { SignupAdapter } from "../../adapters/types";

/** Its unlabelled bot-trap boxes, and the footer's email-only sign-up: left as they are. */
const QUESTIONS: SiteQuestion[] = [
  { id: "honeypot", ask: [/\bxexyz(_cb)?\b/], controls: ["text", "checkbox"], answer: () => leave() },
  { id: "newsletterEmail", ask: [/\bemailonlyregistration_emailaddress\b/], controls: ["text"], answer: () => leave() },
];

/**
 * Furniture stores on one storefront platform, each with its own accounts (Beds 'n' Stuff):
 * /account/Register asks an email and a password, beside two unlabelled bot-trap boxes
 * (xexyz) left empty; "Register" creates the account (its reply {status: 1, message: "success"}) and opens
 * the store's My Account page, or on Beds 'n' Stuff leaves the form showing; a browser signed in is
 * sent on to My Account (/account/Home). Its email-list box is left unticked. Conlin's Furniture
 * was on it until its Register began sending a reCAPTCHA Enterprise score with the form
 * (runRecaptchaAssessment, action "signup"), after which every customer run of it stopped there.
 */
export function furnitureStoreSignup(id: string, name: string, startUrl: string, category: Category): SignupAdapter {
  return {
    kind: "signup",
    id,
    name,
    startUrl,
    allowedDomains: [new URL(startUrl).hostname.split(".").slice(-2).join(".")],
    category,
    async fill(ctx) {
      await ctx.cdp.waitFor('input[name="Password"]', 30_000);
      return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, questions: QUESTIONS, signedInAt: /\/account\/home\b/i, maxSteps: 2 });
    },
  };
}
