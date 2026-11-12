import { fillApplication } from "../../adapters/kit/application";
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
