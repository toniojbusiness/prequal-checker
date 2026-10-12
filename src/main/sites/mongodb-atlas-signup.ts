import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * MongoDB Atlas (cloud database), on its own site: a free-tier account from the first and last
 * name, an optional company (left empty), email, a password and a terms box (ticked), under an
 * invisible reCAPTCHA Enterprise badge (no box). "Create your Atlas account" creates it; it emails
 * a verification link, which Gmail opens.
 */
export default {
  kind: "signup",
  id: "mongodb-atlas-signup",
  name: "MongoDB Atlas",
  startUrl: "https://www.mongodb.com/cloud/atlas/register",
  allowedDomains: ["mongodb.com"],
  category: "services",
  emailed: { from: ["mongodb.com"], link: "mongodb.com" },
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^create your atlas account$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
