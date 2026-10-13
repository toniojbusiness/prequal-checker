import { freshopSignup } from "./families/freshop";

/** Russ's Market (Lincoln, Nebraska), on Freshop: its form also asks for an address and a phone; its Cookiebot banner is answered "Deny". */
export default freshopSignup("russmarket-signup", "Russ's Market", "https://www.russmarket.com/my-account", /^create account$/i, { reject: /^deny$/i });
