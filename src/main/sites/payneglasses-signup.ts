import { magentoSignup } from "./families/magento";

/** Payne Glasses (prescription eyewear), on Magento: its create form asks the email and the password twice; its newsletter and rewards boxes are left unticked. */
export default { ...magentoSignup("payneglasses-signup", "Payne Glasses", "https://www.payneglasses.com/customer/account/create/"), category: "retail-apparel" };
