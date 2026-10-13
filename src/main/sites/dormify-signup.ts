import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Dormify (dorm and small-space home goods), on its own site: its login page asks the email first; "Continue with Email" leads a new one to its account step, with any code it emails read from Gmail. Its separate email-list form is never sent. */
export default {
  kind: "signup",
  id: "dormify-signup",
  name: "Dormify",
  startUrl: "https://www.dormify.com/account/login.html",
  allowedDomains: ["dormify.com"],
  emailed: { from: ["dormify.com"] },
  category: "retail-home",
  async fill(ctx) {
    await ctx.cdp.waitFor('input[type="email"], input[name*="email" i]', 30_000);
    return fillSteps(ctx, { next: /^continue with email$/i, submit: /^(create( an| my)? account|register|sign up)$/i, signUp: true, maxSteps: 4 });
  },
} satisfies SignupAdapter;
