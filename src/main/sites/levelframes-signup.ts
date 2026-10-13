import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Level Frames (custom framing), on its own site: "Join Level Frames" takes the email alone; "Join Now" makes the account and emails a sign-in link, opened from Gmail. */
export default {
  kind: "signup",
  id: "levelframes-signup",
  name: "Level Frames",
  startUrl: "https://www.levelframes.com/join",
  allowedDomains: ["levelframes.com"],
  emailed: { from: ["levelframes.com"], link: "levelframes.com" },
  category: "retail-home",
  async fill(ctx) {
    await ctx.cdp.waitFor('input[type="email"], input[name*="email" i]', 30_000);
    return fillSteps(ctx, { next: /(?!)/, submit: /^join now$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
