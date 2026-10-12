import { magentoSignup } from "./families/magento";

/** ViewSonic, on Magento: its Plumrocket cookie notice, over the form, is answered "Decline Cookies". */
export default magentoSignup("viewsonic-signup", "ViewSonic", "https://www.viewsonic.com/customer/account/create/", {
  cookies: { reject: /^decline cookies$/i, timeoutMs: 8000 },
});
