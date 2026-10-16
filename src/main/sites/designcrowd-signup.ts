import { choice, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its "I'm a customer" or "I'm a designer": a designer, the free worker account. */
const QUESTIONS: SiteQuestion[] = [{ id: "userType", ask: [/\buser ?type\b/i, /\bi'?m a (customer|designer)\b/i], controls: ["radio", "select"], answer: () => choice(/\bdesigner\b/i) }];

/**
 * DesignCrowd, the graphic design freelance marketplace, on its own site: "Account Registration"
 * asks the first name, email and a password, and whether you are a customer or a designer (a
 * designer); the project-notification and agency boxes are left unticked. "Continue" creates the
 * account and the site emails a link to confirm the address; the design-skills pages after it are
 * onboarding and left alone.
 */
export default {
  kind: "signup",
  id: "designcrowd-signup",
  name: "DesignCrowd",
  startUrl: "https://www.designcrowd.com/registration",
  allowedDomains: ["designcrowd.com", "dcassetcdn.com"],
  category: "services",
  emailed: { from: ["designcrowd.com"], link: "designcrowd.com" },
  async fill(ctx) {
    await ctx.cdp.waitFor('input[name="password"]', 30_000);
    // One page: its only button, "Continue", is the create button.
    return fillSteps(ctx, { next: /(?!)/, submit: /^continue$/i, signUp: true, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
