import { withUsernameRule } from "../adapters/kit/username";
import { choice, stateName, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its "Province" list holds the US states (and Canada's provinces); "Project" is the site's own list. */
const QUESTIONS: SiteQuestion[] = [
  { id: "state", ask: [/^province\b/], controls: ["select"], answer: (p) => choice(new RegExp(`^${stateName(p.state)}$`, "i")) },
  { id: "project", ask: [/^project\b/], controls: ["select"], answer: () => choice(/^bumble bee watch$/i) },
];

/**
 * Bumble Bee Watch (bumble bee photo records, run by the Xerces Society and partners), on Django.
 * Its register page is one form: a username (the profile's; not all digits), email, the password
 * twice, first and last name, state, city, ZIP code, the project (Bumble Bee Watch) and a terms
 * box (ticked); "Register" makes the free account.
 */
export default {
  kind: "signup",
  id: "bumblebeewatch-signup",
  name: "Bumble Bee Watch",
  startUrl: "https://www.bumblebeewatch.org/account/register/",
  allowedDomains: ["bumblebeewatch.org"],
  category: "education",
  async fill(ctx) {
    const form = "form.form-bbw-registration";
    await ctx.cdp.waitFor(`${form} input#id_password2`, 30_000);
    const run = withUsernameRule(ctx, (u) => !/^\d+$/.test(u), "Bumble Bee Watch takes only usernames that aren't all digits");
    // One page, so there is never a button to advance with.
    return fillSteps(run, { next: /(?!)/, submit: /^register$/i, signUp: true, form, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
