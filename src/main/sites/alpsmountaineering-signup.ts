import { magentoSignup } from "./families/magento";

/** ALPS Mountaineering (tents, packs and camp furniture), on Magento (no reCAPTCHA in its page). */
export default { ...magentoSignup("alpsmountaineering-signup", "ALPS Mountaineering", "https://alpsmountaineering.com/customer/account/create/"), category: "retail-sports" };
