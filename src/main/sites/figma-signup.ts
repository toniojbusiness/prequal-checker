import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Figma, on its own site: the free Starter plan. The email comes first ("Continue with email"),
 * then the password and name, whose button creates the account; it emails a verification link,
 * which Gmail opens.
 */
export default {
  kind: "signup",
  id: "figma-signup",
  name: "Figma",
  startUrl: "https://www.figma.com/signup",
  allowedDomains: ["figma.com"],
  category: "services",
  emailed: { from: ["figma.com"], link: "figma.com" },
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /^continue with email$/i, submit: /^(create account|sign up|continue|get started)$/i, signUp: true, maxSteps: 4 });
  },
} satisfies SignupAdapter;
