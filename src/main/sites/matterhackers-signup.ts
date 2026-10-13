import { withUsernameRule } from "../adapters/kit/username";
import { leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its username box holds 30 characters. */
const USERNAME_RULE = /^.{1,30}$/;

/** Its "Website" box is a hidden trap for bots (tabindex -1), never filled. */
const QUESTIONS: SiteQuestion[] = [{ id: "websiteTrap", ask: [/^website\b/], controls: ["text"], answer: () => leave() }];

/**
 * MatterHackers (3D printers and filament), on its own accounts site: a username (the profile's),
 * email and the password twice; "Create your MatterHackers account" makes the account and accepts
 * its Privacy Policy and Terms by the click.
 */
export default {
  kind: "signup",
  id: "matterhackers-signup",
  name: "MatterHackers",
  startUrl: "https://accounts.matterhackers.com/auth/matterhackers/create",
  allowedDomains: ["matterhackers.com"],
  category: "retail-electronics",
  async fill(ctx) {
    const form = "form#createForm";
    await ctx.cdp.waitFor(`${form} input#uPasswordConfirm`, 30_000);
    const run = withUsernameRule(ctx, USERNAME_RULE, "MatterHackers takes only usernames of up to 30 characters");
    // One page, so there is never a button to advance with.
    return fillSteps(run, { next: /(?!)/, submit: /^create your matterhackers account$/i, signUp: true, questions: QUESTIONS, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
