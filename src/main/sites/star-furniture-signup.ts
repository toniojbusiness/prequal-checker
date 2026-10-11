import { magentoSignup } from "./families/magento";

/** Star Furniture, on Magento, whose create form posts to /myaccountpages/account/createpost/ and asks for the email twice. */
export default magentoSignup("star-furniture-signup", "Star Furniture", "https://starfurniture.com/customer/account/create/");
