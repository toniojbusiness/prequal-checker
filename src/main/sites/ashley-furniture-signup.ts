import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Ashley's create-account page is one form (name, email twice, phone, an optional second phone,
 * password twice, and a box affirming the person is 13 or older, 18 in California), ending in
 * "Submit". The footer's "$50 off" newsletter box is a separate form and is left empty.
 */
export default {
  kind: "signup",
  id: "ashley-furniture-signup",
  name: "Ashley Furniture",
  startUrl: "https://www.ashleyfurniture.com/register",
  allowedDomains: ["ashleyfurniture.com"],
  fill: (ctx) => fillSteps(ctx, { next: /(?!)/, submit: /^submit$/i, signUp: true, maxSteps: 2 }),
} satisfies SignupAdapter;
