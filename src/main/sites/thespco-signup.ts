import { audienceviewSignup } from "./families/audienceview";

/** The Saint Paul Chamber Orchestra's box-office account, on AudienceView Unlimited (families/audienceview.ts). */
export default audienceviewSignup("thespco-signup", "The Saint Paul Chamber Orchestra", "secure.thespco.org", "thespco.org", /^proceed to checkout$/i);
