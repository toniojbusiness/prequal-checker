import { withPasswordRule } from "../adapters/kit/password";
import { choice, leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Carney, Sandoe & Associates' "New Candidate Application" for independent-school jobs, on its own
 * ASP.NET MVC site (form `#candidateApplicationForm`): name, email, the password twice (6 to 47
 * characters, no spaces), "Are you a U.S. citizen?" and "Are you legally authorized to work in the
 * U.S.?" (asked only of a non-citizen), and the terms box, whose label also opens the terms. "LET'S
 * CONTINUE" sends the form. The resume upload, the "Area of Interest" lists, "How Did You Hear
 * About Us?" and the refer-a-friend boxes are optional and left empty.
 */
const QUESTIONS: SiteQuestion[] = [
  {
    id: "workAuthorized",
    ask: [/\blegally authorized to work\b/i],
    controls: ["radio", "select"],
    answer: (p) => (p.usCitizen === "yes" ? choice(/^yes\b/i) : null),
  },
  { id: "areaOfInterest", ask: [/\barea of interest\b/i], controls: ["select"], answer: () => leave() },
  { id: "heardAbout", ask: [/\bhow did you hear\b/i], controls: ["select", "text"], answer: () => leave() },
  { id: "referFriend", ask: [/\bfriend\b/i], controls: ["text"], answer: () => leave() },
];

export default {
  kind: "signup",
  id: "carney-sandoe-signup",
  name: "Carney, Sandoe & Associates",
  startUrl: "https://candidates.carneysandoe.com/Account/Register",
  allowedDomains: ["carneysandoe.com"],
  category: "education",
  async fill(ctx) {
    const form = "form#candidateApplicationForm";
    await ctx.cdp.waitFor(`${form} input[name="PasswordConfirmation"]`, 30_000);
    const fill = withPasswordRule(ctx, /^\S{6,47}$/, "Carney, Sandoe & Associates takes only passwords of 6 to 47 characters with no spaces");
    // One page, so there is never a button to advance with.
    return fillSteps(fill, { next: /(?!)/, submit: /^let'?s continue$/i, signUp: true, form, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
