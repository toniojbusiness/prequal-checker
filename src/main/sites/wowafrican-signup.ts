import { magentoSignup } from "./families/magento";

/**
 * WowAfrican (human-hair wigs), on Magento without reCAPTCHA: its create form reads "Register".
 * The account waits for the link it emails ("You must confirm your account. Please check your
 * email for the confirmation link"), from a sender not yet known.
 */
export default { ...magentoSignup("wowafrican-signup", "WowAfrican", "https://www.wowafrican.com/customer/account/create/", { submit: /^register$/i }), category: "retail-beauty", asks: ["emailed-link"] };
