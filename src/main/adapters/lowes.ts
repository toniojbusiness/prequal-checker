import { fillSteps } from "./stepFiller";
import type { Adapter } from "./types";

// Lowe's credit cards are issued by Synchrony, whose shared prequalification
// platform hosts the check. Lowes.com's own "Prequalify" links first require a
// Lowes.com account, so the run starts on Synchrony's page directly.
//
// The first page asks for the last 4 of the SSN and a mobile number, then texts a
// code that the user enters during a hand-off; Synchrony then shows the form,
// prefilled, on one page ending in "See if I prequalify". (Its "I don't have a mobile
// phone number" link would skip the text, but saying so would be untrue.)
export const lowes: Adapter = {
  id: "lowes",
  name: "Lowe's",
  startUrl: "https://apply.syf.com/eapply/eapply.action?clientCode=LOWES&preQual=Y&sitecode=lwpqblppn",
  allowedDomains: ["syf.com"],
  softPullPhrases: ["no impact to your credit bureau score", "no impact to your credit score", "prequalifying does not impact your credit"],
  fill: (ctx) =>
    fillSteps(ctx, {
      next: /^continue$/i,
      submit: /see if i pre-?qualify|submit/i,
      maxSteps: 6,
    }),
};
