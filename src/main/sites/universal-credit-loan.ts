import { upgradeRateCheck } from "./families/upgrade-funnel";

/**
 * Universal Credit's personal loan rate check ("Check your rate" on universal-credit.com: "see
 * your rate in just minutes with no impact to your credit score"). Universal Credit is Upgrade
 * under another name ("Website owned and operated by Upgrade, Inc."), on the same funnel (see
 * upgradeRateCheck): filled for the user to submit.
 */
export default upgradeRateCheck("universal-credit-loan", "Universal Credit Personal Loan", "www.universal-credit.com");
