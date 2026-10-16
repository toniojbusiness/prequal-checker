import { choice, text, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its one "Name" box (the profile's full name) and its units (miles and feet). */
const QUESTIONS: SiteQuestion[] = [
  { id: "fullName", ask: [/^(your )?name\b/i], controls: ["text"], answer: (p) => text(`${p.firstName} ${p.lastName}`) },
  { id: "units", ask: [/\bunits?\b/i], controls: ["radio", "select"], answer: () => choice(/\bmiles\b/i) },
];

/**
 * Gravelmap (gravel-road cycling maps and routes, the U.S. National Whitewater Center), on its own
 * site: its log-in page also holds a "Sign up" form (the log-in form beside it is never filled)
 * asking the name, the email, the password twice and the units; "Sign up" creates the free account.
 */
export default {
  kind: "signup",
  id: "gravelmap-signup",
  name: "Gravelmap",
  startUrl: "https://www.gravelmap.com/?login=1&return=%2Fprofile",
  allowedDomains: ["gravelmap.com"],
  category: "retail-sports",
  async fill(ctx) {
    await ctx.cdp.waitFor('input[name="password2"]', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
