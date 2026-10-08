import { CONTINENTAL_FINANCE_SOFT_PULL, fillContinentalFinance } from "./families/continental-finance";
import type { PrequalAdapter } from "../adapters/types";

// The Surge Mastercard (issued by Celtic Bank, serviced by Continental Finance). Its card site,
// surgecardinfo.com, sends "Apply Now" to prequal2.yoursurgecard.com: "See if you pre-qualify",
// Continental Finance's one-page prequalification (see families/continental-finance.ts).
export default {
  id: "surge",
  name: "Surge Mastercard",
  startUrl: "https://prequal2.yoursurgecard.com/",
  allowedDomains: ["yoursurgecard.com"],
  softPullPhrases: CONTINENTAL_FINANCE_SOFT_PULL,
  captchaAtSubmit: true,
  fill: fillContinentalFinance,
} satisfies PrequalAdapter;
