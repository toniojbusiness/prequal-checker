import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Typing.com, on its own site: "Student Signup" with a username, a password, an optional email and
 * an age-13 box (ticked). "Sign Up" creates the free typing-lessons account.
 */
export default {
  kind: "signup",
  id: "typing-com-signup",
  name: "Typing.com",
  startUrl: "https://www.typing.com/student/signup",
  allowedDomains: ["typing.com"],
  category: "education",
  async fill(ctx) {
    await waitForBox(ctx, /user ?name/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
