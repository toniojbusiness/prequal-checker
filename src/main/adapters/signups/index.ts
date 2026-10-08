import type { Adapter } from "../types";
import { royalCaribbean } from "./royalCaribbean";

/** Site account sign-ups, one file per site (or per brand family sharing one account). */
export const signups: Adapter[] = [
  royalCaribbean,
];
