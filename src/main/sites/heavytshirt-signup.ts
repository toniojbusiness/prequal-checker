import { bigcommerceSignup } from "./families/bigcommerce";

/** Heavy T-Shirt (made-in-USA heavyweight T-shirts), on BigCommerce. */
export default { ...bigcommerceSignup("heavytshirt-signup", "Heavy T-Shirt", "heavytshirt.com", "https://www.heavytshirt.com/login.php?action=create_account"), category: "retail-apparel" };
