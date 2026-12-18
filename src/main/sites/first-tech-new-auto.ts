import { firstTechRateCheck } from "./families/first-tech";

/** First Tech Federal Credit Union's new auto loan ("For previous model year and newer cars"), on its "Check my rate" (see firstTechRateCheck). */
export default firstTechRateCheck("first-tech-new-auto", "First Tech Federal Credit Union New Auto Loan", /\bnew auto loans\b/i);
