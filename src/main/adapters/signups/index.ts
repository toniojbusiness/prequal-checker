import type { Adapter } from "../types";
import { converse } from "./converse";
import { crocs } from "./crocs";
import { fabletics } from "./fabletics";
import { lululemon } from "./lululemon";
import { newBalance } from "./newBalance";
import { nike } from "./nike";
import { puma } from "./puma";
import { royalCaribbean } from "./royalCaribbean";
import { sephora } from "./sephora";
import { skechers } from "./skechers";
import { target } from "./target";
import { underArmour } from "./underArmour";
import { vans } from "./vans";

/** Site account sign-ups, one file per site (or per brand family sharing one account), one per line. */
export const signups: Adapter[] = [
  sephora,
  royalCaribbean,
  target,
  underArmour,
  puma,
  converse,
  newBalance,
  skechers,
  crocs,
  vans,
  fabletics,
  nike,
  lululemon,
];
