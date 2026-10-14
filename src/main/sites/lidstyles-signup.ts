import { magentoSignup } from "./families/magento";

/** LidStyles (custom vinyl skins for laptops and tablets), on Magento with no reCAPTCHA; it emails a link that confirms the account. */
export default { ...magentoSignup("lidstyles-signup", "LidStyles", "https://www.lidstyles.com/customer/account/create/", { confirmLink: true }), category: "retail-electronics" };
