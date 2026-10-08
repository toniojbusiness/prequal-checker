import type { Adapter } from "../types";
import { royalCaribbean } from "./royalCaribbean";
import { sephora } from "./sephora";
import { target } from "./target";
import { carnival } from "./carnival";
import { princess } from "./princess";
import { hollandAmerica } from "./hollandAmerica";
import { cunard } from "./cunard";
import { costa } from "./costa";

/** Site account sign-ups, one file per site (or per brand family sharing one account), one per line. */
export const signups: Adapter[] = [
  sephora,
  royalCaribbean,
  target,
  carnival,
  princess,
  hollandAmerica,
  cunard,
  costa,
];
