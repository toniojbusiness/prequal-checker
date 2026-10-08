import { fillSteps } from "../adapters/stepFiller";
import type { PrequalAdapter } from "../adapters/types";

// Mission Lane's "See if I'm Approved" buttons on missionlane.com open this prequalification
// (the invite code is the home page's own). The whole form is one page ending in
// "See if I'll be approved", which the run never clicks.
export default {
  id: "mission-lane",
  name: "Mission Lane",
  startUrl: "https://apply.missionlane.com/prequalification?inviteCode=MLPQDT8081",
  allowedDomains: ["missionlane.com"],
  softPullPhrases: ["no hit to your credit score", "no impact on my credit score"],
  fill: (ctx) =>
    fillSteps(ctx, {
      // One page, so there is never a button to advance with.
      next: /(?!)/,
      submit: /^see if i(['’]ll| will) be approved$/i,
      maxSteps: 2,
    }),
} satisfies PrequalAdapter;
