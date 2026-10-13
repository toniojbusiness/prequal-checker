import { bigcommerceSignup } from "./families/bigcommerce";

/** Karla Colletto (US-made swimwear), on BigCommerce (shop.karlacolletto.com): its form also requires a phone. */
export default {
  ...bigcommerceSignup("karlacolletto-signup", "Karla Colletto", "karlacolletto.com", "https://shop.karlacolletto.com/login.php?action=create_account"),
  category: "retail-apparel",
};
