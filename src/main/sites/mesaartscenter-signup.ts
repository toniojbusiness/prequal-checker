import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Mesa Arts Center, on its AudienceView box office: "Create an Account!" with a title, first name,
 * middle initial, last name, phone, email, street, city, state, country, ZIP, the password twice,
 * an email box and a text-message box (both unticked) and a marketing question (No). "Continue"
 * creates the free box-office account.
 */
export default {
  kind: "signup",
  id: "mesaartscenter-signup",
  name: "Mesa Arts Center",
  startUrl: "https://boxoffice.mesaartscenter.com/Online/createAccount.asp",
  allowedDomains: ["mesaartscenter.com"],
  category: "entertainment",
  platform: "audienceview",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^continue$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
