import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * ScienceWorks Hands-On Museum, on its own ticketing host: "Account Registration" with the first
 * and last name, a company box (unticked), email, address, city, state, ZIP, country and a news box
 * (unticked), under an invisible reCAPTCHA Enterprise badge (no box). "Submit" creates the free
 * account; its password comes from a link it emails, which Gmail opens.
 */
export default {
  kind: "signup",
  id: "scienceworks-signup",
  name: "ScienceWorks Hands-On Museum",
  startUrl: "https://secure.scienceworksmuseum.org/forms/createaccount",
  allowedDomains: ["scienceworksmuseum.org"],
  category: "entertainment",
  emailed: { from: ["scienceworksmuseum.org"], link: "scienceworksmuseum.org" },
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^submit$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
