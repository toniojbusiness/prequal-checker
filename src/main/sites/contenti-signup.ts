import { magentoSignup } from "./families/magento";

/** Contenti (jewelry-making tools and supplies), on Magento: it emails a link that confirms the account ("You must confirm your account"), which Gmail opens. */
export default { ...magentoSignup("contenti-signup", "Contenti", "https://contenti.com/customer/account/create/", { confirmLink: true }), category: "retail-hobbies" };
