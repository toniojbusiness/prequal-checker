import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * SoulCycle (indoor cycling), on its own site: a free rider account in two steps. Step 1 asks for
 * the email, the password twice, birthday, country and state ("Next"); step 2 the name, phone and
 * other optional details, then "Agree & Finish" creates it. Classes are paid for separately.
 */
export default {
  kind: "signup",
  id: "soulcycle-signup",
  name: "SoulCycle",
  startUrl: "https://www.soul-cycle.com/signup/",
  allowedDomains: ["soul-cycle.com"],
  category: "fitness",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /^next$/i, submit: /^agree & finish$/i, signUp: true, maxSteps: 4 });
  },
} satisfies SignupAdapter;
