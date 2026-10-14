import { Construct } from "constructs";
import type { Api } from "./api.ts";
import type { Data } from "./data.ts";
import type { FeatureProps } from "./feature.ts";

/**
 * What the backend protects (Phase 6): GET /sites, the signed site catalog for a device holding the
 * session, and POST /profiles/claim, the per-plan profile limit (docs/api-contract.md). Nothing yet.
 */
export class Sites extends Construct {
  constructor(scope: Construct, id: string, _props: FeatureProps & { api: Api; data: Data }) {
    super(scope, id);
  }
}
