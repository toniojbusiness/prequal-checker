import { magentoSignup } from "./families/magento";

/**
 * GrowGeneration (hydroponic and organic garden supplies), on Magento: its cookie bar is answered
 * "Deny Non-Essential", and its marketing box is unticked if the site ticks it. "Proceed to
 * Commercial Account" beside the create button is never clicked.
 */
export default {
  ...magentoSignup("growgeneration-signup", "GrowGeneration", "https://www.growgeneration.com/customer/account/create/", {
    cookies: { reject: /^deny non-essential$/i },
    submit: /^create an account$/i,
  }),
  category: "retail-home",
};
