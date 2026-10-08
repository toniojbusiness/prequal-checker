import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";
import { enterEmail } from "../adapters/kit/emailFirst";

/**
 * Lululemon signs in and creates accounts from one email-first page ("Sign in or create an
 * account"). A new email gets "Become a member with us" ("Create an account as ..."), ending in
 * "Create an account"; a known one gets its password or one-time code sign-in instead.
 * Membership is free.
 */
export default {
  kind: "signup",
  id: "lululemon-signup",
  name: "Lululemon",
  startUrl: "https://shop.lululemon.com/account/login",
  allowedDomains: ["lululemon.com"],
  async fill(ctx) {
    const email = await enterEmail(ctx, {
      email: 'input[name="username"]',
      button: /^continue$/i,
      newEmail: /become a member with us|create an account as/i,
      knownEmail: /enter (your )?password|send (me )?(a )?one-time code|use a password|we sent you a code|welcome back/i,
    });
    if (email === "existing-account") {
      ctx.log("Lululemon already has an account for this email, so there is nothing to create");
      return "existing-account";
    }
    return fillSteps(ctx, { next: /(?!)/, submit: /^create an account$/i, signUp: true, maxSteps: 3 });
  },
} satisfies SignupAdapter;
