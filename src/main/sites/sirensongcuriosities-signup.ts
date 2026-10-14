import { bigcommerceSignup } from "./families/bigcommerce";

/** Siren Song Curiosities (home decor and curiosities), on BigCommerce: its form also requires a phone. */
export default {
  ...bigcommerceSignup("sirensongcuriosities-signup", "Siren Song Curiosities", "sirensongcuriosities.com", "https://sirensongcuriosities.com/login.php?action=create_account"),
  category: "retail-home",
};
