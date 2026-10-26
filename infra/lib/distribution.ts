import { Aws, Duration } from "aws-cdk-lib";
import { Certificate } from "aws-cdk-lib/aws-certificatemanager";
import { AllowedMethods, CachePolicy, Distribution as CloudFrontDistribution, FunctionCode, FunctionEventType, FunctionRuntime, Function as CloudFrontFunction, HttpVersion, PriceClass, ResponseHeadersPolicy, SecurityPolicyProtocol, ViewerProtocolPolicy, type BehaviorOptions } from "aws-cdk-lib/aws-cloudfront";
import { S3BucketOrigin } from "aws-cdk-lib/aws-cloudfront-origins";
import { BlockPublicAccess, Bucket, BucketEncryption, type CfnBucket, ObjectOwnership } from "aws-cdk-lib/aws-s3";
import { Construct } from "constructs";
import type { FeatureProps } from "./feature.ts";

/**
 * Installers and updates (Phase 7): a private, versioned bucket that only CloudFront may read
 * (origin access control), served over HTTPS at CloudFront's own domain. The layout, which the
 * release script (scripts/release.mjs) writes and the app's updater (src/main/updates.ts) reads:
 *
 *   releases/latest.yml, latest-mac.yml           the update feeds, as electron-updater reads them
 *   releases/OneProfile-<version>-...             each release's installers, never overwritten
 *   releases/OneProfile-latest-...                the newest installer under a name that stays, to link to
 *   legal/<name>.html, legal/<version>/<name>.html the terms and privacy pages (scripts/legal.mjs), cached as they say (5 minutes)
 *   index.html, downloads, contact                the site's pages (scripts/site.mjs), index.html served at the distribution's root
 *   site/<name>-<hash>.webp                       its pictures, never overwritten
 *   ads/reddit/<file>                             the Reddit ads' videos and pictures (scripts/site.mjs), which the Ads API copies
 *
 * What changes from release to release (every name with "latest" in it) is cached a minute; the
 * rest a day by default, and as long as its Cache-Control says (a year, for an installer).
 *
 * Where the environment has a domain (config.domain: prod's oneprofileapp.com), the distribution
 * answers at it and its www name too, with the certificate requested for both in ACM, and the www
 * name redirects to the domain (WWW_REDIRECT). The app and its links keep CloudFront's own domain
 * (url), which goes on answering: the domain is the site's address.
 */
/** A CloudFront Function, on every request: one to the www name is sent, permanently, to the same path at `domain`. */
export function wwwRedirect(domain: string): string {
  return `function handler(event) {
  var request = event.request;
  if (request.headers.host && request.headers.host.value === "www.${domain}") {
    var query = Object.keys(request.querystring).map(function (name) {
      var value = request.querystring[name];
      return value.value === "" ? name : name + "=" + value.value;
    }).join("&");
    return { statusCode: 301, statusDescription: "Moved Permanently", headers: { location: { value: "https://${domain}" + request.uri + (query ? "?" + query : "") } } };
  }
  return request;
}`;
}

export class Distribution extends Construct {
  readonly bucket: Bucket;
  readonly distribution: CloudFrontDistribution;

  constructor(scope: Construct, id: string, { config, prefix }: FeatureProps) {
    super(scope, id);
    this.bucket = new Bucket(this, "Bucket", {
      blockPublicAccess: BlockPublicAccess.BLOCK_ALL,
      objectOwnership: ObjectOwnership.BUCKET_OWNER_ENFORCED,
      // Encrypted with a key S3 owns (no cost, and CloudFront reads it as it is).
      encryption: BucketEncryption.S3_MANAGED,
      enforceSSL: true,
      // A feed or installer overwritten by mistake can be brought back for 90 days.
      versioned: true,
      lifecycleRules: [{ id: "old-versions", noncurrentVersionExpiration: Duration.days(90), abortIncompleteMultipartUploadAfter: Duration.days(7) }],
      // Kept in staging and prod, as customers' installed apps update from it.
      removalPolicy: config.dataRemovalPolicy,
    });
    // Fixed, as the table's is: a changed logical id would make CloudFormation create a new, empty bucket.
    (this.bucket.node.defaultChild as CfnBucket).overrideLogicalId("DownloadsBucket");

    const origin = S3BucketOrigin.withOriginAccessControl(this.bucket);
    const { domain } = config;
    const redirect = domain
      ? new CloudFrontFunction(this, "WwwRedirect", {
          functionName: `${prefix}-www-redirect`,
          comment: `${prefix}: www.${domain.name} to ${domain.name}`,
          code: FunctionCode.fromInline(wwwRedirect(domain.name)),
          runtime: FunctionRuntime.JS_2_0,
        })
      : null;
    const behavior = (cachePolicy: CachePolicy | typeof CachePolicy.CACHING_OPTIMIZED): BehaviorOptions => ({
      origin,
      viewerProtocolPolicy: ViewerProtocolPolicy.HTTPS_ONLY,
      allowedMethods: AllowedMethods.ALLOW_GET_HEAD,
      cachePolicy,
      compress: true,
      responseHeadersPolicy: ResponseHeadersPolicy.SECURITY_HEADERS,
      ...(redirect ? { functionAssociations: [{ function: redirect, eventType: FunctionEventType.VIEWER_REQUEST }] } : {}),
    });
    const changing = new CachePolicy(this, "ChangingCache", {
      cachePolicyName: `${prefix}-latest`,
      comment: `${prefix}: what each release changes (the update feeds, the latest installers), a minute at most`,
      defaultTtl: Duration.minutes(1),
      maxTtl: Duration.minutes(1),
      minTtl: Duration.seconds(0),
      enableAcceptEncodingGzip: true,
      enableAcceptEncodingBrotli: true,
    });
    this.distribution = new CloudFrontDistribution(this, "Cdn", {
      comment: `${prefix}: installers and updates`,
      defaultBehavior: behavior(CachePolicy.CACHING_OPTIMIZED),
      // The site's home page, at the distribution's root (its address, with no file name in it).
      defaultRootObject: "index.html",
      additionalBehaviors: { "*latest*": behavior(changing) },
      // North America and Europe's edges: the cheapest class, and where the customers are.
      priceClass: PriceClass.PRICE_CLASS_100,
      httpVersion: HttpVersion.HTTP2_AND_3,
      ...(domain
        ? {
            domainNames: [domain.name, `www.${domain.name}`],
            // CloudFront takes certificates from us-east-1 alone.
            certificate: Certificate.fromCertificateArn(this, "Certificate", `arn:${Aws.PARTITION}:acm:us-east-1:${Aws.ACCOUNT_ID}:certificate/${domain.certificateId}`),
            minimumProtocolVersion: SecurityPolicyProtocol.TLS_V1_2_2021,
          }
        : {}),
    });
  }

  /** The distribution's base URL, without a trailing slash. */
  get url(): string {
    return `https://${this.distribution.distributionDomainName}`;
  }
}
