import type { Adapter } from "../types";
import { royalCaribbean } from "./royalCaribbean";
import { sephora } from "./sephora";
import { target } from "./target";
import { nordstrom } from "./nordstrom";
import { jcpenney } from "./jcpenney";
import { bloomingdales } from "./bloomingdales";
import { victoriasSecret } from "./victoriasSecret";
import { bathAndBodyWorks } from "./bathAndBodyWorks";

/** Site account sign-ups, one file per site (or per brand family sharing one account), one per line. */
export const signups: Adapter[] = [
  sephora,
  royalCaribbean,
  target,
  nordstrom,
  jcpenney,
  bloomingdales,
  victoriasSecret,
  bathAndBodyWorks,
];
