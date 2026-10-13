import { magentoSignup } from "./families/magento";

/** Whisker Seeker Tackle (catfish rods and tackle), on Magento (no reCAPTCHA in its page). */
export default { ...magentoSignup("whiskerseeker-signup", "Whisker Seeker Tackle", "https://whiskerseeker.com/customer/account/create/"), category: "retail-sports" };
