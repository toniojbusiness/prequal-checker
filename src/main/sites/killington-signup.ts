import { aspenwareSignup } from "./families/aspenware";

/** Killington Resort's store, on Aspenware with its own Auth0 sign-in (signin.killington.com). */
export default aspenwareSignup("killington-signup", "Killington Resort", "https://shop.killington.com/login", ["killington.com"]);
