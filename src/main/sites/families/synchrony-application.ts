import { fillApplication } from "../../adapters/kit/application";
import { followLink } from "../../adapters/kit/links";
import type { HardPullAdapter } from "../../adapters/types";

/**
 * Store card applications Synchrony issues for its retailers, on one application platform
 * (apply.syf.com/eapply/eapply.action?clientCode=<the retailer's>), the one each retailer's credit
 * card page links its "Apply now" to. Filled up to the step that may send it, for the user to
 * review and submit; never submitted by the app.
 */
export function synchronyApplication(id: string, name: string, clientCode: string): HardPullAdapter {
  return {
    kind: "hardpull",
    id,
    name,
    startUrl: `https://apply.syf.com/eapply/eapply.action?clientCode=${clientCode}`,
    allowedDomains: ["syf.com", "synchrony.com"],
    fill: (ctx) => fillApplication(ctx),
  };
}

/**
 * The same application for the stores and Synchrony's own network cards that it knows by a
 * `uniqueId` instead of a client code (etail.mysynchrony.com/eapply/eapply.action?uniqueId=<the
 * store's>): the address the store's page on synchrony.com (synchrony.com/marketplace/partner), or
 * the store's own credit page, links its "Apply now" to. A store whose page links only "See if you
 * prequalify" links the same address with `&preQual=Y` (Rooms To Go's site links both): the
 * application is the address without it. The prequalification itself texts a code to the phone, so
 * it is never used (removed from the app 2026-10-08). `query` is what else the store's link
 * carries, its tracking codes left out.
 */
export function synchronyStoreApplication(id: string, name: string, uniqueId: string, query = ""): HardPullAdapter {
  return {
    kind: "hardpull",
    id,
    name,
    startUrl: `https://etail.mysynchrony.com/eapply/eapply.action?uniqueId=${uniqueId}${query ? `&${query}` : ""}`,
    allowedDomains: ["mysynchrony.com", "syf.com", "synchrony.com"],
    fill: (ctx) => fillApplication(ctx),
  };
}

/**
 * The same application for a store whose own credit page builds its "Apply Now" link, its client
 * and site codes included (Harbor Freight's): the run opens the store's `page`, on `storeDomain`,
 * and opens that link's address, the application on apply.syf.com or etail.mysynchrony.com, in the
 * panel. Never the page's "See if You Prequalify" link, the prequalification that texts a code.
 */
export function synchronyApplicationFrom(id: string, name: string, page: string, storeDomain: string): HardPullAdapter {
  return {
    kind: "hardpull",
    id,
    name,
    startUrl: page,
    allowedDomains: [storeDomain, "syf.com", "mysynchrony.com", "synchrony.com"],
    async fill(ctx) {
      await followLink(ctx.cdp, /^apply now\b/i, /(^|\.)(syf|mysynchrony)\.com$/);
      return fillApplication(ctx);
    },
  };
}
