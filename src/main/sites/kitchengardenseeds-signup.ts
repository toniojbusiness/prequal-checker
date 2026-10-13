import { magentoSignup } from "./families/magento";

/** Kitchen Garden Seeds, on Magento without reCAPTCHA: its middle name is left empty and its newsletter and remote-assistance boxes unticked. */
export default { ...magentoSignup("kitchengardenseeds-signup", "Kitchen Garden Seeds", "https://www.kitchengardenseeds.com/customer/account/create/"), category: "retail-home" };
