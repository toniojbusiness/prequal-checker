import { magentoSignup } from "./families/magento";

/** Katz's Delicatessen (ships from New York), on Magento: its newsletter and remote-assistance boxes are left unticked. */
export default { ...magentoSignup("katzsdelicatessen-signup", "Katz's Delicatessen", "https://katzsdelicatessen.com/customer/account/create/"), category: "retail-food" };
