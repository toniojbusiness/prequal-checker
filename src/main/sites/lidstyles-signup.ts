import { magentoSignup } from "./families/magento";

/** LidStyles (custom vinyl skins for laptops and tablets), on Magento with no reCAPTCHA. */
export default { ...magentoSignup("lidstyles-signup", "LidStyles", "https://www.lidstyles.com/customer/account/create/"), category: "retail-electronics" };
