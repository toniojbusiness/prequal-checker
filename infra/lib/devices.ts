import { Construct } from "constructs";
import type { Api } from "./api.ts";
import type { Data } from "./data.ts";
import type { FeatureProps } from "./feature.ts";

/**
 * Devices and the one session at a time (Phase 5): POST /devices/register, GET /devices,
 * DELETE /devices/{id}, POST and DELETE /sessions/lease (docs/api-contract.md). Nothing yet.
 */
export class Devices extends Construct {
  constructor(scope: Construct, id: string, _props: FeatureProps & { api: Api; data: Data }) {
    super(scope, id);
  }
}
