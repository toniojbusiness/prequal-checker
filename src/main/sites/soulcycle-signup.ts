import { text, type SiteQuestion } from "../adapters/questions";
import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Its required "Emergency Contact Name": the captain's answer (2026-10-12) is the other profile's
 * owner, the same name with "Jr" for the main profile and without it for the Jr profile.
 */
const QUESTIONS: SiteQuestion[] = [
  {
    id: "emergencyContactName",
    ask: [/\bemergency contact name\b/i],
    controls: ["text"],
    answer: (p) => text(`${p.firstName} ${p.lastName}${p.nameSuffix === "jr" ? "" : " Jr"}`),
  },
];

/**
 * SoulCycle (indoor cycling), on its own site: a free rider account in two steps. Step 1 asks for
 * the email, the password twice, birthday, country and state ("Next"); step 2 the name, phone, an
 * emergency contact (see QUESTIONS) and other optional details, then "Agree & Finish" creates it,
 * and a code it emails may follow, which Gmail types. Classes are paid for separately.
 */
export default {
  kind: "signup",
  id: "soulcycle-signup",
  name: "SoulCycle",
  startUrl: "https://www.soul-cycle.com/signup/",
  allowedDomains: ["soul-cycle.com"],
  category: "fitness",
  emailed: { from: ["soul-cycle.com"] },
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /^next$/i, submit: /^agree & finish$/i, signUp: true, questions: QUESTIONS, maxSteps: 4 });
  },
} satisfies SignupAdapter;
