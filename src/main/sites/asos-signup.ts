import { leave, QUESTIONS as GLOBAL_QUESTIONS, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";
import { enterEmail } from "../adapters/kit/emailFirst";

const global = (id: string) => GLOBAL_QUESTIONS.find((q) => q.id === id)!;

const QUESTIONS: SiteQuestion[] = [
  // "Date of Birth:" in three dropdowns labelled only "Day", "Month" (January to December) and
  // "Year".
  { ...global("birthDay"), ask: [/^day( \||$)/], controls: ["select"] },
  { ...global("birthMonth"), ask: [/^month( \||$)/], controls: ["select"] },
  { ...global("birthYear"), ask: [/^year( \||$)/], controls: ["select"] },
  // "Mostly interested in:" Womenswear or Menswear, a shopping preference that comes chosen.
  { id: "floorPreference", ask: [/\bfloorpreference\b/], controls: ["radio"], answer: () => leave() },
];

/**
 * ASOS signs in and creates accounts from one email-first page ("Enter your email to sign in or
 * join"). Continue looks the email up: a known one gets its password ("Forgot password?") or a
 * one-time code, a new one "We love new faces :)", the join form: first and last name, a
 * password of at least 10 characters, date of birth (see QUESTIONS), "Mostly interested in"
 * (left as it comes) and an optional "Email me about discounts and new drops" box, left as it
 * is, ending in "Join ASOS", which accepts the terms by the click itself. The join form was read
 * from the site's script, as the email step can't be passed without typing. The start address
 * picks the US store.
 */
export default {
  kind: "signup",
  id: "asos-signup",
  name: "ASOS",
  startUrl: "https://my.asos.com/my-account?lang=en-US&store=US&country=US",
  allowedDomains: ["asos.com"],
  async fill(ctx) {
    const email = await enterEmail(ctx, {
      email: "input#email",
      button: /^continue$/i,
      newEmail: /we love new faces|mostly interested in/i,
      knownEmail: /forgot password\?|enter your code|welcome back/i,
    });
    if (email === "existing-account") {
      ctx.log("ASOS already has an account for this email, so there is nothing to create");
      return "existing-account";
    }
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^join asos$/i, signUp: true, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
