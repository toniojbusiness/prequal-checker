import { fillSteps } from "../adapters/stepFiller";
import type { PrequalAdapter } from "../adapters/types";

// Regions' "Check for preapproved offers", linked as "Check for preapproval" from
// regions.com/personal-banking/credit-cards ("Check to see if you are preapproved for a Regions
// credit card offer, with no impact to your credit score"). Three pages of apply.regions.com,
// each ending at "Continue" but the last: name, citizenship, date of birth, SSN, phone (with
// "This is not a mobile phone number"), email, a foreign political official attestation and
// the electronic records consent, both left to the user; "Your Address"; and "Employment &
// Income" (employment status and employer, a student checkbox, total annual income and a
// "Confirm Income" checkbox, housing status and payment, and an acknowledgement that Regions
// may make a soft inquiry, both left to the user), ending at "Check for Offers", which the run
// never clicks. Nothing is texted or emailed on the way.
export default {
  id: "regions",
  name: "Regions",
  startUrl: "https://apply.regions.com/creditcards/",
  allowedDomains: ["regions.com"],
  softPullPhrases: ["no impact to your credit score"],
  fill: (ctx) =>
    fillSteps(ctx, {
      // Anchored: its exit and save-progress dialogs have "Yes, continue" and "No, continue".
      next: /^continue$/i,
      submit: /^check for offers$/i,
      maxSteps: 6, // three pages today
    }),
} satisfies PrequalAdapter;
