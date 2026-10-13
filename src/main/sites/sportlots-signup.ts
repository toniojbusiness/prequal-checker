import { withPasswordRule } from "../adapters/kit/password";
import { withUsernameRule } from "../adapters/kit/username";
import { QUESTIONS as GLOBAL_QUESTIONS, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** "Sportlots ID. Must consist of exactly 8 letters (A-Z,a-z) or numbers (0-9)". */
const USERNAME_RULE = /^[A-Za-z0-9]{8}$/;

/** Its password boxes hold 10 characters, of letters, digits and # only. */
const PASSWORD_RULE = /^[A-Za-z0-9#]{1,10}$/;

/** Its Sportlots ID is the account's username. */
const QUESTIONS: SiteQuestion[] = [{ ...GLOBAL_QUESTIONS.find((q) => q.id === "username")!, ask: [/^sportlots id\b/, /\bcust_val2\b/] }];

/**
 * SportLots (sports card marketplace), on its own site: country (its state list opens once one is
 * picked), name, address, a Sportlots ID (the profile's username, where it fits), email, an
 * optional phone and the password twice. "Submit Registration" makes the account and accepts the
 * User Agreement by the click.
 */
export default {
  kind: "signup",
  id: "sportlots-signup",
  name: "SportLots",
  startUrl: "https://www.sportlots.com/cust/custbin/newcust.tpl?goto=query",
  allowedDomains: ["sportlots.com"],
  category: "retail-hobbies",
  async fill(ctx) {
    const form = "form#reg";
    await ctx.cdp.waitFor(`${form} input[name="psswd2"]`, 30_000);
    const named = withUsernameRule(ctx, USERNAME_RULE, "SportLots takes only IDs of exactly 8 letters or digits");
    const run = withPasswordRule(named, PASSWORD_RULE, "SportLots takes only passwords of up to 10 letters, digits and #");
    // One page, so there is never a button to advance with.
    return fillSteps(run, { next: /(?!)/, submit: /^submit registration$/i, signUp: true, questions: QUESTIONS, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
