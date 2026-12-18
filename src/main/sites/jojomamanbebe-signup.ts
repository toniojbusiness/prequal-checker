import { enterEmail } from "../adapters/kit/emailFirst";
import { choice, stateName, text, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Its state list has no label, only "Select State" as its first option. Its "House Number & Street
 * Name" box is typed as plain text: picking from the street suggestions left it empty.
 */
const QUESTIONS: SiteQuestion[] = [
  { id: "addressLine1", ask: [/^house number & street name\b/], controls: ["text"], answer: (p) => text(p.addressLine1.split(",")[0]!.trim()) },
  { id: "state", ask: [/templates\[4\]\.value/], controls: ["select"], answer: (p) => choice(new RegExp(`^${stateName(p.state)}$`, "i")) },
];

/**
 * JoJo Maman Bébé's own US account site. Since December 2026 its register address opens on the
 * email ("Enter your email address to continue", "We'll check if you already have an account");
 * after Continue a new email gets "Quick Secure Sign Up" ("Looks like you don't have an account
 * with this email address"): title, first and last name, phone, address and password; "Register
 * My Account" makes it. A known email gets its sign-in instead.
 */
export default {
  kind: "signup",
  id: "jojomamanbebe-signup",
  name: "JoJo Maman Bébé",
  startUrl: "https://account.jojomamanbebe.com/us/en/CustomerRegistration",
  allowedDomains: ["jojomamanbebe.com"],
  async fill(ctx) {
    const email = await enterEmail(ctx, {
      email: "input#EmailOrAccountNumber",
      button: /^continue$/i,
      newEmail: /\bdon['’]t have an account with this e-?mail\b|\bquick secure sign up\b/i,
      // The email page never says "password"; the create form does, and is told first.
      knownEmail: /\bwelcome back\b|\bpassword\b/i,
    });
    if (email === "existing-account") {
      ctx.log("JoJo Maman Bébé already has an account for this email, so there is nothing to create");
      return "existing-account";
    }
    await ctx.cdp.waitFor('form#register_form input#Password', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register my account$/i, signUp: true, questions: QUESTIONS, form: 'form#register_form', maxSteps: 2 });
  },
} satisfies SignupAdapter;
