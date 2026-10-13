import { magentoSignup } from "./families/magento";

/** Nite Ize (gear ties, lights and carry gear), on Magento (no reCAPTCHA in its page). */
export default { ...magentoSignup("niteize-signup", "Nite Ize", "https://niteize.com/customer/account/create/"), category: "retail-sports" };
