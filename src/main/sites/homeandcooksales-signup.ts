import { magentoSignup } from "./families/magento";

/**
 * Home and Cook Sales (discount cookware), on Magento: its form adds an optional date of birth, and
 * it emails a link that confirms the account ("You must confirm your account"), which Gmail opens.
 */
export default {
  ...magentoSignup("homeandcooksales-signup", "Home and Cook Sales", "https://homeandcooksales.com/index.php/customer/account/create", { confirmLink: true }),
  category: "retail-home",
};
