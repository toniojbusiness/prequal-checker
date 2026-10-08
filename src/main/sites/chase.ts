import { fillSteps } from "../adapters/stepFiller";
import type { PrequalAdapter } from "../adapters/types";

// Chase's "Check for Offers" page (creditcards.chase.com/check-for-preapproved-offers) opens
// this pre-approval form in a new window from "Get Started", so the run starts on the form
// itself. It is one page of Chase's design-system web components (inputs, dropdowns and
// buttons inside shadow roots): name, home address, SSN and gross annual income, then an
// "I've read and agree" checkbox left for the user, ending at "Find my offers".
export default {
  id: "chase",
  name: "Chase",
  startUrl: "https://secure.chase.com/web/oao/application/card?cfgCode=PREAPPROVEDCONCC&flowVersion=REACT#/origination/preapproved/index/index;cellCode=63D5",
  allowedDomains: ["chase.com"],
  softPullPhrases: ["no impact to your credit score"],
  fill: (ctx) =>
    fillSteps(ctx, {
      next: /^(next|continue)$/i,
      submit: /^find my offers$/i,
      maxSteps: 4, // one page today
    }),
} satisfies PrequalAdapter;
