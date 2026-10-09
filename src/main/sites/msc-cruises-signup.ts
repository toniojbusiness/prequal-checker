import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * MSC Cruises' "Create account" leads to its Azure AD B2C sign-up page (on b2clogin.com): email,
 * password twice and a terms box, ending in "Create". The email must be verified first: "Send
 * verification code" emails a code, which the user types in and verifies before "Create" works,
 * or Gmail types it from the email and clicks "Verify code" (see SignupAdapter.emailed).
 * The account also enrolls in MSC Voyagers Club, which is free.
 */
export default {
  kind: "signup",
  id: "msc-cruises-signup",
  name: "MSC Cruises",
  // Redirects to the B2C sign-up page.
  startUrl: "https://www.msccruisesusa.com/my-msc/registration/registration-redirect",
  allowedDomains: ["msccruisesusa.com", "b2clogin.com"],
  // Azure AD B2C sends the code "on behalf of MSC Cruises" from Microsoft's own address.
  emailed: { from: ["msccruisesusa.com", "msonlineservicesteam@microsoftonline.com"], confirm: /^verify code$/i },
  fill: (ctx) => fillSteps(ctx, { next: /^send verification code$/i, submit: /^create$/i, signUp: true, maxSteps: 3 }),
} satisfies SignupAdapter;
