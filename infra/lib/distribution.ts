import { Construct } from "constructs";
import type { FeatureProps } from "./feature.ts";

/** Installers and updates (Phase 7): a private S3 bucket behind CloudFront. Nothing yet. */
export class Distribution extends Construct {
  constructor(scope: Construct, id: string, _props: FeatureProps) {
    super(scope, id);
  }
}
