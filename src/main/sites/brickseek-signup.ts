import { handOffIfBlocked, type SiteBlocker } from "../adapters/guards";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Clerk's code box (one box, or one per digit), on its "Verify your email" step. */
const CODE_BOX = 'input[autocomplete="one-time-code"], input[name^="codeInput"], input[data-input-otp]';

const BLOCKERS: SiteBlocker[] = [{ selector: CODE_BOX, what: "the code BrickSeek emailed you", emailed: true }];

/**
 * BrickSeek's own site, its sign-in run by Clerk: the "Create your account" page asks an email and
 * a password, and its "Continue" creates the account and then asks for the code it emails to
 * confirm the address, on the same page, a moment after the click. The run waits for that step
 * and types the code from Gmail where the user has connected it, else hands it over.
 */
export default {
  kind: "signup",
  id: "brickseek-signup",
  name: "BrickSeek",
  startUrl: "https://brickseek.com/sign-up",
  allowedDomains: ["brickseek.com"],
  emailed: { from: ["brickseek.com"] },
  async fill(ctx) {
    const { cdp } = ctx;
    await cdp.waitFor('input[name="emailAddress"]', 30_000);
    // One page, so there is never a button to advance with.
    const sent = await fillSteps(ctx, { next: /(?!)/, submit: /^continue$/i, signUp: true, blockers: BLOCKERS, maxSteps: 2 });
    if (sent !== "submitted") return sent;
    try {
      await cdp.waitFor(CODE_BOX, 20_000);
    } catch {
      return sent;
    }
    await handOffIfBlocked(ctx, BLOCKERS);
    return sent;
  },
} satisfies SignupAdapter;
