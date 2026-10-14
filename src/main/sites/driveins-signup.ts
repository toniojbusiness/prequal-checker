import { leave, text, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * The display name is the profile's first name, and the "Leave this field empty" box is a trap
 * no person fills.
 */
const QUESTIONS: SiteQuestion[] = [
  { id: "displayName", ask: [/^display name\b/], controls: ["text"], answer: (p) => text(p.firstName) },
  { id: "honeypot", ask: [/^leave this field empty\b/], controls: ["text"], answer: () => leave() },
];

/**
 * Drive-Ins.com (the drive-in theater database and museum), on its own site: /signup asks a
 * display name, the email and the password twice (8 or more characters), with a required "I agree
 * to the Terms of Service and Privacy Policy" box, ticked; "Create Account" creates the
 * membership and emails a link to verify the email, opened from Gmail. The site turns a form
 * sent within seconds of the page loading down ("Your submission was too fast"), so the run waits
 * 15 s before filling it.
 */
export default {
  kind: "signup",
  id: "driveins-signup",
  name: "Drive-Ins.com",
  startUrl: "https://www.drive-ins.com/signup",
  allowedDomains: ["drive-ins.com"],
  category: "entertainment",
  emailed: { from: ["drive-ins.com"], link: "drive-ins.com" },
  async fill(ctx) {
    const form = "form#signup-form-page";
    await ctx.cdp.waitFor(`${form} #signup-password-confirm-page`, 30_000);
    await ctx.cdp.sleep(15_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, maxSteps: 2, questions: QUESTIONS });
  },
} satisfies SignupAdapter;
