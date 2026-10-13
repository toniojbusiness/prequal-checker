import { magentoSignup } from "./families/magento";

/** Baen Books (science fiction and fantasy books and ebooks), on Magento: its create form also asks the phone and the address; its company is left empty. */
export default { ...magentoSignup("baen-signup", "Baen Books", "https://www.baen.com/customer/account/create/"), category: "retail-hobbies" };
