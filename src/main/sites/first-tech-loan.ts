import { firstTechRateCheck } from "./families/first-tech";

/** First Tech Federal Credit Union's fixed-rate personal loan, on its "Check my rate" (see firstTechRateCheck). */
export default firstTechRateCheck("first-tech-loan", "First Tech Federal Credit Union Personal Loan", /\bfixed rate loan\b/i);
