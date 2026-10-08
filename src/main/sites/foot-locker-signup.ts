import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Foot Locker, Kids Foot Locker and Champs Sports share one free FLX Rewards account: creating
 * one is joining FLX. One page (name, email, mobile number, ZIP, password, an optional
 * marketing emails box) ending in "Join FLX Rewards", whose click agrees to the terms.
 */
export default {
  kind: "signup",
  id: "foot-locker-signup",
  name: "Foot Locker, Kids Foot Locker, Champs Sports",
  startUrl: "https://www.footlocker.com/account/create",
  allowedDomains: ["footlocker.com"],
  // One page, so there is never a button to advance with.
  fill: (ctx) => fillSteps(ctx, { next: /(?!)/, submit: /^join flx rewards$/i, signUp: true, maxSteps: 2 }),
} satisfies SignupAdapter;
