import { fillSteps } from "../adapters/stepFiller";
import type { PrequalAdapter } from "../adapters/types";

// Citi's personal loan "Let's check your rate" for new clients (linked as "Check your rate" from
// citi.com/personal-loans: "Checking your personal loan interest rate will not affect your credit
// score."), on Citi's own lending app: four steps, each with "Clicking "Next" won't impact your
// credit score.", from "How will this loan help you?" (the loan's purpose, as buttons) and "Next:
// Personal Information" through name, SSN and date of birth, to the rate check. Its marketing page
// also says Citi runs a hard inquiry for the later application; a final step saying so is left for
// review (submitDecision). A different product from the card pre-qualification (citi.ts).
export default {
  id: "citi-loan",
  name: "Citi Personal Loan",
  startUrl: "https://online.citi.com/US/nga/lendingv2/ntc/application/loan",
  allowedDomains: ["citi.com"],
  softPullPhrases: ["won't impact your credit score", "won’t impact your credit score", "will not affect your credit score"],
  fill: (ctx) =>
    fillSteps(ctx, {
      // "Next" or "Next: Personal Information", never a "Next" that asks for the rate itself.
      next: /^next(?!.*\b(rates?|offers?|results?|submit|check)\b)(: [a-z ]+)?$/i,
      submit: /^(next: )?(check|see|get) (my |your )?(rate|rates|offers?)$|^submit$/i,
      maxSteps: 8,
    }),
} satisfies PrequalAdapter;
