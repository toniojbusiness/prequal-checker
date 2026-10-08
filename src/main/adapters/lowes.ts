import type { Cdp } from "../cdp";
import { fillSteps } from "./stepFiller";
import type { Adapter } from "./types";

/** Clicks the first visible link whose text matches; links aren't buttons, so clickButton can't. */
async function clickLink(cdp: Cdp, text: RegExp, timeoutMs = 15_000): Promise<void> {
  const tag = `(() => {
    const re = new RegExp(${JSON.stringify(text.source)}, ${JSON.stringify(text.flags)});
    const link = [...document.querySelectorAll("a")].find(a => a.getClientRects().length > 0 && re.test(a.innerText.trim()));
    if (!link) return false;
    link.dataset.pqId = "pq-link";
    return true;
  })()`;
  try {
    await cdp.waitUntil(tag, timeoutMs, `the "${text.source}" link`);
  } catch {
    throw new Error(`Couldn't find the "${text.source}" link`);
  }
  await cdp.click(`[data-pq-id="pq-link"]`);
}

// Lowe's credit cards are issued by Synchrony, whose shared prequalification
// platform hosts the check. Lowes.com's own "Prequalify" links first require a
// Lowes.com account, so the run starts on Synchrony's page directly.
export const lowes: Adapter = {
  id: "lowes",
  name: "Lowe's",
  startUrl: "https://apply.syf.com/eapply/eapply.action?clientCode=LOWES&preQual=Y&sitecode=lwpqblppn",
  allowedDomains: ["syf.com"],
  softPullPhrases: ["no impact to your credit bureau score", "no impact to your credit score", "prequalifying does not impact your credit"],
  async fill(ctx) {
    // The first page looks the applicant up from the last 4 of their SSN and a text
    // message code. This link opens the one-page form to fill in by hand instead.
    await clickLink(ctx.cdp, /^i don.t have a mobile phone number$/i);
    // The form sits under a loading screen until every resource on the page has loaded,
    // which a slow third-party script can stretch past a minute. Waiting for the link to
    // be gone too keeps the run from reading the first page before it is replaced.
    try {
      await ctx.cdp.waitUntil(`!document.querySelector('[data-pq-id="pq-link"]') && document.readyState === "complete"`, 120_000, "the form to load");
    } catch (err) {
      if (!(err instanceof Error && err.message.startsWith("Timed out"))) throw err;
      await ctx.handOff("Synchrony's form is still loading. Once you can see it, click Continue.");
    }
    return fillSteps(ctx, {
      // A single page with no Next: filling it reaches the final step.
      next: /(?!)/,
      submit: /see if i pre-?qualify|submit/i,
      maxSteps: 4,
    });
  },
};
