import { audienceviewSignup } from "./families/audienceview";

/**
 * The Saint Paul Chamber Orchestra's box-office account, on AudienceView Unlimited
 * (families/audienceview.ts). It says its passwords need 9 or more characters with a lower-case
 * letter, and turned the main one down with no reason, so it takes letters and digits only.
 */
export default audienceviewSignup("thespco-signup", "The Saint Paul Chamber Orchestra", "secure.thespco.org", "thespco.org", /^proceed to checkout$/i, {
  rule: /^(?=.*[a-z])[A-Za-z0-9]{9,}$/,
  takes: "The Saint Paul Chamber Orchestra takes only passwords of 9 or more letters and digits with a lower-case letter",
});
