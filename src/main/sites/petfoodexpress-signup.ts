import { choice } from "../adapters/questions";
import { bigcommerceSignup } from "./families/bigcommerce";

/**
 * Pet Food Express runs a BigCommerce store (petfood.express). It adds a required "Delivery
 * Preference" (no signature, or a signature from anyone or the recipient), a harmless preference
 * answered with its first choice, "No signature required".
 */
export default bigcommerceSignup("petfoodexpress-signup", "Pet Food Express", "petfood.express", "https://www.petfood.express/login.php?action=create_account", [
  { id: "deliveryPreference", ask: [/delivery preference/], controls: ["radio"], answer: () => choice(/^no signature required$/i) },
]);
