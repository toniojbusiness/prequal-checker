import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** StoryBundle (DRM-free ebook bundles), on its own site: its create page asks the email and the password twice; "Create Account" creates the account. */
export default {
  kind: "signup",
  id: "storybundle-signup",
  name: "StoryBundle",
  startUrl: "https://www.storybundle.com/users/new",
  allowedDomains: ["storybundle.com"],
  category: "retail-print",
  async fill(ctx) {
    const form = 'form:has(input[type="password"])';
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
