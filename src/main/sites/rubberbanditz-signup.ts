import { magentoSignup } from "./families/magento";

/**
 * Rubberbanditz (resistance bands and fitness gear), on Magento. Its create form carries an invisible
 * reCAPTCHA, which may turn into a CAPTCHA on a later run.
 */
export default { ...magentoSignup("rubberbanditz-signup", "Rubberbanditz", "https://www.rubberbanditz.com/customer/account/create/"), category: "fitness" };
