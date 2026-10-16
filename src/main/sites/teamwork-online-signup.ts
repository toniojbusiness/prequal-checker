import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * TeamWork Online, the sports and live-event job board, on its own Rails site: the "Sign Up" form
 * `#new_user` asks the first and last name, email and a password; "Continue" creates the
 * job-seeker account. What it asks after that (job preferences) is left alone.
 */
export default {
  kind: "signup",
  id: "teamwork-online-signup",
  name: "TeamWork Online",
  startUrl: "https://www.teamworkonline.com/sign_up",
  allowedDomains: ["teamworkonline.com"],
  category: "services",
  async fill(ctx) {
    const form = "form#new_user";
    await ctx.cdp.waitFor(`${form} input[name="user[password]"]`, 30_000);
    // One page: its only button, "Continue", is the create button.
    return fillSteps(ctx, { next: /(?!)/, submit: /^continue$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
