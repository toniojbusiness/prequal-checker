import { magentoSignup } from "./families/magento";

/** Home and Cook Sales (discount cookware), on Magento: its form adds an optional date of birth. */
export default { ...magentoSignup("homeandcooksales-signup", "Home and Cook Sales", "https://homeandcooksales.com/index.php/customer/account/create"), category: "retail-home" };
