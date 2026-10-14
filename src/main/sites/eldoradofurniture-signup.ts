import { withPasswordRule } from "../adapters/kit/password";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** The site's password rule, from its boxes' labels: 8 or more characters with a digit and an upper- and a lower-case letter. */
const PASSWORD_RULE = /^(?=.*\d)(?=.*[a-z])(?=.*[A-Z]).{8,}$/;

/**
 * El Dorado Furniture (furniture and mattresses, Miami), on its own site: /account/ holds a sign-in
 * form (never filled) and the register form: full name, the email and a password; its "Register"
 * goes on to a step to review the account before signing up, whose button creates it.
 */
export default {
  kind: "signup",
  id: "eldoradofurniture-signup",
  name: "El Dorado Furniture",
  startUrl: "https://www.eldoradofurniture.com/account/",
  allowedDomains: ["eldoradofurniture.com"],
  category: "retail-home",
  async fill(ctx) {
    await ctx.cdp.waitFor('input[name="acp_password"]', 30_000);
    const run = withPasswordRule(ctx, PASSWORD_RULE, "El Dorado Furniture takes only passwords of 8 or more characters with a digit and an upper- and a lower-case letter");
    return fillSteps(run, {
      next: /^register$/i,
      submit: /^(sign up|create (my |an |your )?account|confirm|complete( (my )?registration)?|finish|submit)$/i,
      signUp: true,
      // The register form; the review step's page, where it isn't, is read whole.
      form: 'form:has(input[name="acp_password"])',
      maxSteps: 3,
    });
  },
} satisfies SignupAdapter;
