import { krogerSignup } from "./families/kroger";

// One Kroger account signs in at every Kroger-run banner (Fred Meyer, Ralphs, King Soopers,
// Smith's, Fry's, QFC, ...): their sign-in pages share the same login.kroger.com journey.
export default krogerSignup("kroger-signup", "Kroger, Fred Meyer", "kroger.com");
