import { magentoSignup } from "./families/magento";

/** Kent Wang (menswear), on Magento: its create button reads "Sign Up". */
export default { ...magentoSignup("kentwang-signup", "Kent Wang", "https://www.kentwang.com/customer/account/create/", { submit: /^sign up$/i }), category: "retail-apparel" };
