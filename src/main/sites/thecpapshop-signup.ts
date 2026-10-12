import { magentoSignup } from "./families/magento";

/** The CPAP Shop, on Magento: its create button reads "Create an Account >". */
export default magentoSignup("thecpapshop-signup", "The CPAP Shop", "https://www.thecpapshop.com/customer/account/create/", { submit: /^create an account >$/i });
