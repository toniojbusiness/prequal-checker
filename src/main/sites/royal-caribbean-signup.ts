import type { SignupAdapter } from "../adapters/types";
import { fillRoyalCaribbeanGroupSignup } from "./families/royal-caribbean-group";

export default {
  kind: "signup",
  id: "royal-caribbean-signup",
  name: "Royal Caribbean",
  startUrl: "https://www.royalcaribbean.com/myaccount/signin",
  allowedDomains: ["royalcaribbean.com"],
  fill: fillRoyalCaribbeanGroupSignup,
} satisfies SignupAdapter;
