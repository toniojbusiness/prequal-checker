import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * ParkingAccess (airport parking reservations), on its own site: a free account from the first and
 * last name, phone, email and a password, under reCAPTCHA v3 (no box). "Create Your Account"
 * creates it.
 */
export default {
  kind: "signup",
  id: "parkingaccess-signup",
  name: "ParkingAccess",
  startUrl: "https://parkingaccess.com/signup",
  allowedDomains: ["parkingaccess.com"],
  category: "travel",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^create your account$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
