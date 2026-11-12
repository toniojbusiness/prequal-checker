import { fillApplication } from "../../adapters/kit/application";
import { followLink } from "../../adapters/kit/links";
import type { HardPullAdapter } from "../../adapters/types";

/**
 * Bank of America's credit card applications: each card's page on bankofamerica.com builds its
 * "Apply Now" link in the page (no address of its own to start on), so the run opens the card's page
 * and opens that link's address, the application on secure.bankofamerica.com, in the panel. Filled
 * up to the step that may send it, for the user to review and submit; never submitted by the app.
 */
export function bankOfAmericaApplication(id: string, name: string, page: string): HardPullAdapter {
  return {
    kind: "hardpull",
    id,
    name,
    startUrl: `https://www.bankofamerica.com/credit-cards/products/${page}/`,
    // Its scripts and styles come from its own bac-assets.com.
    allowedDomains: ["bankofamerica.com", "bac-assets.com"],
    async fill(ctx) {
      // "Apply Now", which starts the application; never "See if you prequalify", a soft pull of its own.
      await followLink(ctx.cdp, /^apply now\b/i, /(^|\.)bankofamerica\.com$/);
      return fillApplication(ctx);
    },
  };
}
