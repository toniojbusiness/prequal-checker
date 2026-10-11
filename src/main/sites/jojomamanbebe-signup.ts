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
 * JoJo Maman Bébé's own US account site: title, first and last name, email, password, phone and
 * address, and an email box, unticked; "Register My Account" makes it.
 */
export default {
  kind: "signup",
  id: "jojomamanbebe-signup",
  name: "JoJo Maman Bébé",
  startUrl: "https://account.jojomamanbebe.com/us/en/CustomerRegistration",
  allowedDomains: ["jojomamanbebe.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('form#register_form input#Password', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register my account$/i, signUp: true, questions: QUESTIONS, form: 'form#register_form', maxSteps: 2 });
  },
} satisfies SignupAdapter;
