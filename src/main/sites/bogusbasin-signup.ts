import { aspenwareSignup } from "./families/aspenware";

/** Bogus Basin (a nonprofit ski area)'s store, on Aspenware with its own Auth0 sign-in (login.bogusbasin.org). */
export default aspenwareSignup("bogusbasin-signup", "Bogus Basin", "https://shop.bogusbasin.org/login", ["bogusbasin.org"]);
