import { magentoSignup } from "./families/magento";

/** Lang Antiques (antique and estate jewelry), on Magento: its create button reads "Register". */
export default { ...magentoSignup("langantiques-signup", "Lang Antiques", "https://www.langantiques.com/customer/account/create/", { submit: /^register$/i }), category: "retail-jewelry" };
