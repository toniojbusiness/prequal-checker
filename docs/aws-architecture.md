# AWS architecture

OneProfile stays a desktop app: it fills forms on the customer's computer, from a profile
encrypted there. AWS decides who may use it: sign-in, trials, subscriptions and devices. This
page describes what runs in AWS, why, what it costs, and the plan from here. How to deploy it is
in [deployment.md](deployment.md).

Phases 1 to 4 are in place: the infrastructure (`infra/`), the backend (`backend/`) with
`GET /health`, `GET /me` and `POST /terms`, the app's API layer (`src/main/api/`), signing in
to the OneProfile account from the app's sign-in screen, and each account's state, trial and plan,
worked out by the backend; so are Phase 7's installers and updates, Phase 5's devices (each
plan's computers, each added by signing in on it, removing one within the month's swaps, which
signs it out) with the plan's profile limit, its one session at a time (taken over from another
of its computers), Phase 6's site catalog: a customer build of the app carries no
site of its own, and runs the signed catalog the backend hands to an account that may use the app
on one of its computers ("Phase 6, as built"); the owner's account with the testers it invites
("The owner and testers, as built"); and Phase 8's payments with Stripe (Checkout to subscribe, the
customer portal to manage, and the signed webhook that alone writes a subscription). The app opens
only to an account signed in that the backend let in within the last day, and shows a computer's
profiles only to the account they belong to ("The sign-in screen and whose profiles", below); once
open, the session is what gates runs: they don't start, and end after their current step, once the
backend says another computer has it. The owner's internal build carries its sites as before.

## Overview

```
Customer's computer                         AWS account (one stack per environment)
+-------------------------------+           +--------------------------------------------------+
| OneProfile (Electron)         |           |  API Gateway HTTP API  ---- JWT authorizer ----+ |
|                               |  HTTPS    |   GET /health (open)                           | |
|  main process                 | --------> | /me /terms /devices /sessions /profiles /sites | |
|   src/main/api/               |           |   /runs /admin/testers POST /billing/...       v |
|    ApiClient, AuthService,    |           |   POST /webhooks/stripe (open)     Cognito user pool
|    DeviceService, ... (one    |           |        v                                         |
|    service a feature)         |           |  Lambda functions (Node.js 24, arm64)            |
|                               |           |        |-----> DynamoDB table (accounts)         |
|                               |           |        |-----> Secrets Manager (keys, secrets)   |
|                               |           |        |-----> Cognito (devices, testers)       |
|  site catalog: checked with   |  HTTPS    |        |-----> S3 (signed site catalogs)         |
|  its public key, kept 24 h    | <-------- |  S3 download link (5 min), signed by KMS key     |
|  profile, SSN, license,       |           |        |-----> Stripe's API (billing)           |
|  Gmail tokens, site results:  |           |        v                                         |
|  never leave the computer     |           |  CloudWatch Logs, 5xx alarm -> SNS email         |
+-------------------------------+           +--------------------------------------------------+
        | the system's browser                                  ^ signed events
        v                                                       |
   Stripe Checkout, customer portal ----------------------- Stripe
```

Installers and updates come from a private S3 bucket behind CloudFront (Phase 7, below), which
the app reads with no credentials. The site catalog is published to a private S3 bucket of its
own, signed with a KMS key, by the deployer or GitHub Actions (`npm run catalog`), and the app
downloads it through a link `GET /sites` signs for a few minutes. Payment happens on Stripe's own
pages, opened in the browser; Stripe tells the backend what happened through the webhook (Phase 8,
below).

## Decisions

These follow the plan, with the differences called out.

- **AWS CDK v2 in TypeScript** (`infra/`), over SAM or Terraform. The app is TypeScript, so the
  infrastructure is too: typed per-environment config (`infra/lib/environments.ts`), assertion
  tests (`infra/test/`), and no state file to host, as CloudFormation keeps the state. SAM is YAML
  with weak testing; Terraform needs its own state bucket and lock table.
- **HTTP API**, not REST API: about 70% cheaper and has a JWT authorizer built in. What it lacks:
  AWS WAF, API keys and per-client usage plans. Throttling is per stage, across all callers. At
  about 100 customers that is enough; WAF would need CloudFront in front ($5 a month and up).
- **Node.js 24, not 22.** Node 22 reaches its end of life in April 2027, six months from now, and
  Lambda retires runtimes soon after. Node 24 is the current LTS (to April 2028). The handlers
  are async, which nodejs24.x requires.
- **A protected `GET /me` now.** An authorizer only exists once a route uses it, so `GET /me`
  returns the caller's user id. It makes the authorizer testable as soon as it is deployed
  (`401` without a token) and is where Phase 3 and 4 add the account's state.
- **Every route is protected by default.** The API's default authorizer is the Cognito one;
  `GET /health` is the one route marked open. A future route someone forgets to mark is closed.
- **Plan entitlements in the table** (`PLAN#<plan>` items), as the captain decided limits are
  configurable: Pro's and Run's devices, people and device swaps can change without a deploy.
  The backend's code holds the defaults the items are seeded from (Phase 4), and an account's own
  `ENTITLEMENTS` item can override any of them (a support grant of a third device, say).
- **No email in DynamoDB.** Cognito holds the email; the table is keyed by Cognito's user id
  (`sub`). One copy of the address, which Cognito keeps verified, rather than a second that can go
  stale.
- **Staging keeps its data as prod does** (retained, point-in-time recovery, deletion
  protection), so a change that would replace or delete the table or user pool fails there before
  it reaches prod. Dev is disposable.
- **Self sign-up is on**, as the app signs customers up (Phase 3), the terms accepted with it. An
  administrator can still make an account; its first sign-in chooses its own password.
- **The backend bundles itself** (`backend/build.mjs`, esbuild, as the app's own `build.mjs`
  does). The CDK app runs it at every synth, so a deploy never ships an older build than its
  sources.
- **TypeScript runs on Node directly** (type stripping, Node 22.18 and later) for the CDK app and
  the tests: no ts-node or tsx to install.
- **Self-contained folders.** `infra/` and `backend/` have their own `package.json`, lockfile and
  `tsconfig.json`. Nothing in them is bundled into the app, which still has no runtime
  dependencies; the app's build only reads `config/backend.json`.

## Resources

One CloudFormation stack per environment, `PrequalChecker-<env>`, with every name carrying the
environment (`prequal-checker-<env>...`) and every resource tagged `app=prequal-checker` and
`environment=<env>`. The account and region come from the deploy, never from code. The names keep
the app's earlier name, Prequal Checker: renaming them would make CloudFormation replace the user
pool and the table.

| Resource | Name | What it is for |
| --- | --- | --- |
| API Gateway HTTP API | `prequal-checker-<env>` | The app's API, `$default` stage, auto-deployed; CORS for the phone app's page alone (the downloads distribution's origin: `GET`, `POST`, `DELETE`, the `authorization` and `content-type` headers, kept a day) |
| JWT authorizer | `CognitoJwt` | Checks Cognito tokens (issuer, signature, expiry, app client) on every route but `/health` and the phone app's |
| JWT authorizer | `PhoneJwt` | The phone app's routes (`/phone/app/...`): its own app client's tokens alone ("The phone companion, as built") |
| API Gateway WebSocket API | `prequal-checker-<env>-relay`, stage `live` (`RelayUrl` output) | The phone relay: a computer and its paired phones listen on it for what the other sent, sealed end to end; `$connect` takes a one-time ticket, a `ping` route answers keepalives with nothing (a mock integration), the API's throttle. No access log of its own (a WebSocket stage's needs the account's API Gateway logging role, which every environment shares): its `$connect` and `$disconnect` functions log a line a connection |
| Lambda functions | `prequal-checker-<env>-phonePairingStart`, `-phonePairingGet`, `-phonePairingCancel`, `-phonePairsCreate`, `-phonePairsList`, `-phonePairsRemove`, `-relayTicket`, `-relaySend` | The computer's side of the phone companion: `POST`, `GET` and `DELETE /phone/pairing` (its offer to pair a phone), `POST`, `GET /phone/pairs` and `DELETE /phone/pairs/{pairId}` (its phones), `POST /phone/relay/ticket` and `/phone/relay/send` (its ticket to the relay, and a sealed message to a phone) |
| Lambda functions | `prequal-checker-<env>-phoneAppPairingGet`, `-phoneAppPairingAnswer`, `-phoneAppUnpair`, `-phoneAppTicket`, `-phoneAppSend` | The phone app's: `GET` and `POST /phone/app/pairing` (the offer, and its answer), `DELETE /phone/app/pair`, `POST /phone/app/ticket` and `/phone/app/send` |
| Lambda functions | `prequal-checker-<env>-relayConnect`, `-relayDisconnect` | The relay's `$connect` (a ticket taken, the connection recorded, the other side told) and `$disconnect` |
| Lambda function | `prequal-checker-<env>-postConfirmation` | Cognito's post confirmation trigger: a forgotten password reset signs out every computer on the account (`AdminUserGlobalSignOut`) and records when (`signedOutAt`), so older access tokens are refused |
| Lambda function | `prequal-checker-<env>-preSignUp` | Cognito's pre sign-up trigger: checks a new account's email (its shape, and that its domain takes email, by DNS) and confirms the account and its email at once, so no sign-up code is emailed |
| Lambda function | `prequal-checker-<env>-health` | `GET /health`: `{"status":"ok","environment":...,"version":...}` |
| Lambda function | `prequal-checker-<env>-me` | `GET /me`: the signed-in caller, their terms, and their account's state, trial, plan and entitlements; starts the trial; reads from Stripe the discount of a subscription written before discounts were (25 seconds) |
| Lambda function | `prequal-checker-<env>-trialSignups` | `POST /trial/signups`: a sign-up starting on the free trial takes one of its 30 sign-ups, one a site and profile |
| Lambda function | `prequal-checker-<env>-terms` | `POST /terms`: records an acceptance of the terms |
| Lambda function | `prequal-checker-<env>-devicesRegister` | `POST /devices/register`: registers the installation within the plan's devices, ACTIVE at once for the sign-in that asked |
| Lambda function | `prequal-checker-<env>-devicesList` | `GET /devices`: the account's devices and what the plan allows |
| Lambda function | `prequal-checker-<env>-devicesRemove` | `DELETE /devices/{installationId}`: removes a device within the plan's swaps, and has Cognito forget it |
| Lambda function | `prequal-checker-<env>-sessionsLease` | `POST /sessions/lease`: takes or renews the account's one session, or takes it over from another computer, its user asking |
| Lambda function | `prequal-checker-<env>-sessionsRelease` | `DELETE /sessions/lease`: gives the session up, as the app quits |
| Lambda function | `prequal-checker-<env>-profilesClaim` | `POST /profiles/claim`: claims a person against the plan's |
| Lambda function | `prequal-checker-<env>-sites` | `GET /sites`: the signed site catalog published now, with a 5-minute link to its script, for an account that may use the app on one of its active devices |
| Lambda functions | `prequal-checker-<env>-adminTestersCreate`, `-adminTestersList`, `-adminTestersCancel` | `POST`, `GET` and `DELETE /admin/testers`: the owner invites, lists and cancels testers |
| Lambda function | `prequal-checker-<env>-billingCheckout` | `POST /billing/checkout`: a Stripe Checkout page for a plan, or the customer portal for a subscription on (25 seconds, for Stripe's calls) |
| Lambda function | `prequal-checker-<env>-runsStart` | `POST /runs`: a run starting; on OneProfile Run, charged once on the saved card before it starts, unless a retry (25 seconds) |
| Lambda functions | `prequal-checker-<env>-runsBegin`, `-runsRefund` | `POST /runs/{runId}/begin` and `/refund`: a charged run's first site starting, after which it is never refunded; or its failure to start, refunded at once (the refund's 25 seconds) |
| Lambda function | `prequal-checker-<env>-runsSweep` | Every hour (an EventBridge rule, `rate(1 hour)`, tried twice more on a failure): refunds each charged OneProfile Run run whose first site never started within its day (5 minutes, up to 100 runs a sweep) |
| Lambda function | `prequal-checker-<env>-billingPortal` | `POST /billing/portal`: Stripe's customer portal for the account (25 seconds) |
| Lambda function | `prequal-checker-<env>-billingSwitch` | `GET /billing/switch`: what Pro's move between monthly and yearly comes to now, Stripe's preview of it (25 seconds) |
| Lambda functions | `prequal-checker-<env>-accountData`, `-accountDelete` | `GET /account/data`: everything the backend holds about the account; `DELETE /account`: the account deleted by its owner, with the password proved in the last 5 minutes (25 seconds, for Stripe's calls) ("Your data, as built") |
| Lambda function | `prequal-checker-<env>-stripeWebhook` | `POST /webhooks/stripe`, open: Stripe's signed events, the only writer of a subscription (25 seconds) |
| Lambda functions | `prequal-checker-<env>-backupGet`, `-backupVersions`, `-backupVersion`, `-backupUpload`, `-backupDelete` | `GET /backup`, `GET /backup/versions`, `GET /backup/versions/{versionId}`, `POST /backup/upload`, `DELETE /backup`: the account's backup of its profiles, sealed on the computer ("Backups, as built"): where it is, links to download and upload it, its versions, and its deletion. Each may `Query` the table (the account's checks) and only its own calls on the backup bucket's `backups/*`: `s3:GetObject`, `s3:GetObjectVersion` and the bucket's `s3:ListBucket` to read; `s3:ListBucketVersions` to list; `s3:PutObject` and `s3:GetObject` to sign an upload (S3 takes a write naming the ETag it replaces only from a signer that may read the object); `s3:ListBucketVersions`, `s3:DeleteObject` and `s3:DeleteObjectVersion` to delete |
| IAM role (one a function) | generated | Its grants are one inline policy of its own, `grants` (`InlineRole`), not a policy beside it. Each function may write its own log group, and make only its own calls: `preSignUp` none (it asks DNS alone); `postConfirmation` `UpdateItem` on the table and Cognito's `AdminUserGlobalSignOut` on the user pool (in a policy of its own, as the pool names the function); `me` `Query`, `GetItem`, `PutItem`, `UpdateItem` on the table, the fingerprint secret, Stripe's key, and Cognito's `AdminGetUser` (for `POST /account/email`, in its function: which account has an address; the change itself is made with the user's own access token); `trialSignups` `Query`, `GetItem`, `PutItem`, `UpdateItem` on the table's read; `terms` `GetItem`, `PutItem`, `UpdateItem`; `devicesRegister` `Query`, `GetItem`, `PutItem`, `UpdateItem`, and Cognito's `AdminForgetDevice` on the user pool; `devicesList` `Query`, `GetItem`, `PutItem`; `devicesRemove` those and `UpdateItem`, `DeleteItem`, `AdminForgetDevice`, and `execute-api:ManageConnections` on the phone relay's connections (a removed computer's pairs undone); `sessionsLease` `Query` and `PutItem`; `sessionsRelease` `Query` and `DeleteItem`; `profilesClaim` `Query`, `GetItem`, `PutItem`, `UpdateItem` and the fingerprint secret; `sites` `Query`, and `s3:GetObject` of the catalog bucket's `catalog/*` and its `s3:ListBucket` (so a catalog not published yet is told from a refusal); `adminTestersCreate` `Query`, `PutItem`, and Cognito's `AdminCreateUser` (with a temporary password, no email) and `AdminGetUser`; `adminTestersList` `Query` on the table and on GSI1 alone, and `AdminGetUser`; `adminTestersCancel` `Query`, `PutItem`, `UpdateItem` and `AdminGetUser`; `billingCheckout` `Query`, `GetItem`, `PutItem`, `UpdateItem`, Stripe's key and `AdminGetUser`; `billingPortal` and `billingSwitch` `Query` and Stripe's key; `runsStart` `Query`, `GetItem`, `PutItem`, `UpdateItem`, `DeleteItem` and Stripe's key; `runsBegin` `Query`, `GetItem`, `PutItem`, `UpdateItem`, `DeleteItem` and nothing of Stripe's; `runsRefund` and `runsSweep` `Query`, `GetItem`, `UpdateItem`, `DeleteItem` and Stripe's key; `stripeWebhook` `GetItem`, `PutItem`, `UpdateItem`, `Query` on GSI1 alone, Stripe's key and the webhook secret; `accountData` `Query`, `GetItem`, and Cognito's `AdminGetUser` and `AdminListDevices`, and `s3:GetObject` of the reports bucket's `reports/*`; `accountDelete` `Query`, `GetItem`, `PutItem`, `UpdateItem`, `DeleteItem`, Stripe's key, Cognito's `AdminDeleteUser`, the one role that may delete a user (the caller's own), and `s3:DeleteObject` of `reports/*`, and `execute-api:ManageConnections` on the phone relay's connections (to tell them the account is gone, and close them); the phone companion's functions each `Query` and only their own writes on the table (`PutItem`, `UpdateItem` or `DeleteItem`, as each makes them), and only those that tell the other side something (`phonePairsCreate`, `phonePairsRemove`, `relaySend`, `phoneAppUnpair`, `phoneAppSend`, `relayConnect`, `relayDisconnect`) `execute-api:ManageConnections` on the relay's connections. No role may change a user's groups, attributes or password (a changed email is the user's own call, with their token), and none may send email or call SES |
| Cognito user pool | `prequal-checker-<env>` | Customers' accounts: self sign-up, confirmed at once by the pre sign-up trigger, email sign-in, verified email, 12-character passwords with all four character kinds, optional TOTP MFA, every device remembered (device tracking), Essentials plan; its emails, a forgotten password's code and a changed email's (to the new address), from Cognito's own sender in every environment; a changed email takes effect once its code is entered (`keepOriginal`) |
| Cognito user pool group | `owners` | The owner's account (unrestricted, never billed), named in its access token's `cognito:groups`; only the admin script puts an account in it |
| Cognito app client | `prequal-checker-<env>-desktop` | The desktop app: public (no secret), SRP sign-in, refresh tokens 30 days, access and ID tokens 1 hour, 10 minutes for a sign-in's steps, token revocation, no user-existence errors, OAuth off |
| Cognito app client | `prequal-checker-<env>-phone` (`PhoneClientId` output) | The phone app, as the desktop app's: public, SRP sign-in, the same token lifetimes and revocation, OAuth off. Its tokens open the phone app's routes alone, and the desktop app's are refused there |
| DynamoDB table | `prequal-checker-<env>` | Accounts, trials, subscriptions, devices (below) |
| Secrets Manager secret | generated (`FingerprintSecret`) | The key of the backend's HMACs of what the app fingerprints, each with its own prefix: a computer's machine key for its one trial (Phase 4), and a profile's fingerprint (Phase 5). Random, made by Secrets Manager; `me` and `profilesClaim` read it. Kept as the table is, as a new one would make every key in the table mean nothing |
| Secrets Manager secret | generated (`PaymentWebhookSecret`) | The Stripe webhook endpoint's signing secret (`whsec_...`), which the setup script puts in it (a random placeholder before, which no signature matches); `stripeWebhook` alone reads it. Its properties never change, so no deploy generates a new value over Stripe's |
| Secrets Manager secret | `prequal-checker/<env>/stripe-secret-key` (`StripeSecretKeyName` output): the owner's, not the stack's | The environment's Stripe secret key (a test key in dev and staging); the payment functions alone read it (not `runsBegin`) |
| CloudWatch log groups | `/aws/lambda/prequal-checker-<env>-<function>`, `/aws/apigateway/prequal-checker-<env>` | Function logs (JSON) and API access logs |
| CloudWatch alarm | `prequal-checker-<env>-api-5xx` | 5 or more server errors in 5 minutes, in every environment |
| CloudWatch alarm | `prequal-checker-<env>-runs-sweep-errors` | The runs sweep failed in an hour (a run it couldn't settle: a refund may be owed; its log says which) |
| SNS topic | `prequal-checker-<env>-alarms` | Where the alarm goes: an email subscription for `toniojbusiness@gmail.com` (`ALARM_EMAIL` in `infra/lib/environments.ts`), confirmed once from the email AWS sends |
| S3 bucket | generated (`DownloadsBucketName` output) | Installers and the update feeds (Phase 7): private, public access blocked, versioned (old versions kept 90 days), encrypted (SSE-S3), HTTPS only; retained in staging and prod |
| CloudFront distribution | its own `*.cloudfront.net` domain (`DownloadsUrl` output) | Serves the bucket over HTTPS only (origin access control: only this distribution may read it), North America and Europe's edges; in prod also at `oneprofileapp.com` and `www.oneprofileapp.com` (DNS at Cloudflare, ACM certificate requested by hand, www redirected by a CloudFront Function); the site at its root, `/pricing`, `/downloads` and `/contact`, with the Reddit ads' videos and pictures at `/ads/reddit/` (`npm run site`) and the phone app at `/phone/` (`npm run phone-app`) |
| CloudFront cache policy | `prequal-checker-<env>-latest` | What each release changes (every name with `latest` in it: the feeds, the latest installers), cached a minute; the rest with the managed CachingOptimized policy |
| KMS key | alias `prequal-checker-<env>-catalog` (`CatalogKeyArn` output) | Signs the site catalog's manifests: ECDSA P-256 (`ECC_NIST_P256`, `SIGN_VERIFY`). Its public key is in the app (`config/backend.json`'s `catalogPublicKey`). It also signs the Mac's updates (`src/main/updateSignature.ts`). Its policy lets the account administer it but not use it (no `kms:*`, no grants), and `kms:Sign` to the deployer (IAM Identity Center's AdministratorAccess roles), the publisher role and the releaser role alone; no function may use it. Retained in staging and prod, as every app built for them carries its public key |
| S3 bucket | generated (`BackupBucketName` output, `BackupBucket`) | The accounts' backups, one object an account (`backups/<userId>/profiles.bin`), sealed on the computer with a key only the user's backup passphrase makes: private, public access blocked, versioned (each upload a version; one replaced kept 30 days, and the 10 replaced last however old), encrypted (SSE-S3), HTTPS only, and every `PutObject` conditional (its policy refuses one with neither `If-Match` nor `If-None-Match`); retained in staging and prod. Only the backup functions use it |
| S3 bucket | generated (`CatalogBucketName` output) | The signed site catalogs (`scripts/catalog.mjs`): private, public access blocked, versioned (old versions kept 90 days), encrypted (SSE-S3), HTTPS only; retained in staging and prod. Only `GET /sites` reads it, and only the deployer and the publisher write it |
| IAM role | `prequal-checker-<env>-catalog-publisher` (`CatalogPublisherRoleArn` output) | GitHub Actions publishing the catalog as each deploy's last step (`.github/workflows/deploy.yml`) and on each push to master that changes a site (`catalog.yml`), trusted through GitHub's OpenID Connect provider as this repository's job in its GitHub environment, run from master (the token's `ref` is `refs/heads/master`, so no other branch's workflow gets it), for an hour at a time: it may read and write the bucket's `catalog/*`, list it, sign with the catalog key, and read its own stack's outputs, and nothing else |
| IAM role | `prequal-checker-<env>-deployer` (`DeployerRoleArn` output) | GitHub Actions deploying the stack (`.github/workflows/deploy.yml`, `infra/lib/github.ts`), trusted as the publisher is, for an hour at a time: it makes, reads and runs its own stack's change sets, hands CloudFormation the CDK bootstrap's execution role, uploads to the bootstrap's bucket, reads the catalog key's public key, and uploads the terms and billing pages, the site, the Reddit ads' files and the phone app (the downloads bucket's `legal/*`, `billing/*`, `index.html`, `pricing`, `downloads`, `contact`, `site/*`, `ads/reddit/*` and `phone/*`): not the releases. It also uploads and deletes the notice, the one object `notice.json` (`.github/workflows/notice.yml`): the only thing of the bucket it may delete. It assumes no other role, so it can deploy no other stack, and it signs no catalog. Its own stack's change sets run as the CDK bootstrap's execution role, which has AdministratorAccess: what a change set makes can do anything in the account, the other environments' stacks included |
| IAM role | `prequal-checker-<env>-releaser` (`ReleaserRoleArn` output) | GitHub Actions publishing the app's releases (`.github/workflows/release.yml`), trusted as the publisher is, for an hour at a time: it reads its own stack's outputs, lists the downloads bucket (a feed not published yet is then a 404, not a 403), reads and writes its `releases/*`, and signs the Mac's update with the catalog key, and nothing else, as the release job runs `npm ci` and electron-builder: it can't publish a catalog, as the catalog bucket is the publisher's |

There is no VPC, NAT gateway, EC2, RDS, EKS or ECS: nothing that bills by the hour.

### What is deployed

| Environment | Stack | Deployed | State |
| --- | --- | --- | --- |
| dev | `PrequalChecker-dev`, account 976033325938, us-east-1 | 2026-10-15 (UTC), no emails but a forgotten password's, on Phase 5's session lease (step 9), Phase 8's payments (step 8), the owner and testers, OneProfile Pro and Run (`POST /runs`), and a password reset's sign-out of every computer (the post confirmation trigger) | `GET /health` answers 200 `{"status":"ok","environment":"dev","version":"0.1.0"}`; every other route without a token answers 401; the app signs up, in and out against it, shows the account's trial and plan, registers its computer, lists and removes computers, and claims profiles; a customer build loads its sites from the signed dev catalog `GET /sites` hands it; the owner's account (the `owners` group) has no limits and invites, lists and cancels testers; an account subscribes through Stripe Checkout (test mode) and manages its subscription in the customer portal, the webhook writing what Stripe says; one computer at a time holds the account's session, another takes it over at once; since 2026-10-15, no email but a forgotten password's: sign-up confirmed by the pre sign-up trigger's email check, a new computer added by its sign-in alone, a tester's temporary password shown to the owner; a password reset signs out every other computer at its next request; on 2026-10-18 the phone companion, from its branch before its merge (its relay, functions and app client, and the phone app at `/phone/`): a phone-sized browser and the desktop app paired by the QR code's link and by the code typed, started YOLO runs (Everything and a section) and a scheduled run, watched and stopped them, answered an emailed code (in a YOLO run's wait and a site run's hand-off), skipped a site waiting at the computer, answered a site question, got "YOLO run finished" pushed, and unpaired from either side; deleting the account told the phone at once and left nothing of it |
| staging | `PrequalChecker-staging`, account 976033325938, us-east-1 | 2026-10-15 (UTC), its first release, release 1.1.0 and its Stripe sandbox (deployment.md, "Deployed so far") | `GET /health` answers 200; Pro and Run check out in its Stripe sandbox (test mode) |
| prod | `PrequalChecker-prod` | not yet | |

Dev's resources: the API `prequal-checker-dev`, the functions `prequal-checker-dev-preSignUp`, `-postConfirmation`, `-health`,
`-me`, `-terms`, `-devicesRegister`, `-devicesList`, `-devicesRemove`, `-sessionsLease`, `-sessionsRelease`, `-profilesClaim`, `-sites`, `-adminTestersCreate`, `-adminTestersList`, `-adminTestersCancel`, `-runsStart`, `-billingCheckout`, `-billingPortal` and `-stripeWebhook` with their log groups, the user pool `prequal-checker-dev` with its `owners` group, and its app
client `prequal-checker-dev-desktop`, the table `prequal-checker-dev`, the access log group
`/aws/apigateway/prequal-checker-dev`, the webhook and fingerprint secrets (their names are
generated: `PaymentWebhookSecret...` and `FingerprintSecret...`, tagged `environment=dev`), and since 2026-10-14 the downloads bucket
(`prequalchecker-dev-downloadsbucket-...`) and its CloudFront distribution, made anew later that
day as `https://ds8hgu56nq2pu.cloudfront.net` (the first, which test releases 1.0.0 and 1.0.1 were
published to, is gone), which serves the terms, privacy and billing pages and test release 1.0.0;
the site catalog's KMS key (`alias/prequal-checker-dev-catalog`), bucket
(`prequalchecker-dev-catalogbucket-...`) and publisher role (`prequal-checker-dev-catalog-publisher`);
the deployer role (`prequal-checker-dev-deployer`); and the alarm topic
(`prequal-checker-dev-alarms`) with its 5xx alarm.
Its API URL, user pool and app client ids, downloads URL and catalog public key are in
`config/backend.json`, the one place they are written. The account has GitHub Actions' OpenID
Connect provider (`token.actions.githubusercontent.com`), made once for every environment's
GitHub roles (deployment.md, section 15). The account also has the CDK's
`CDKToolkit` bootstrap stack for us-east-1.

### How the environments differ

| | dev | staging | prod |
| --- | --- | --- | --- |
| Table, user pool, secret on stack deletion | deleted | retained | retained |
| Table point-in-time recovery (35 days) | off | on | on |
| Table and user pool deletion protection | off | on | on |
| Stack termination protection | off | on | on |
| Log retention | 1 week | 1 month | 3 months |
| API throttle (requests/s, burst), each route | 5, 10 | 5, 10 | 20, 40 |
| `POST /billing/checkout` and `/billing/portal` (each a few of Stripe's calls, which Stripe limits the account to: 25 a second in test mode, 100 live) | 2, 5 | 2, 5 | 2, 5 |
| `GET /billing/switch` (three of Stripe's calls, asked as the Account card shows a Pro plan's Switch and as the pointer comes to it) | 5, 10 | 5, 10 | 5, 10 |
| 5xx alarm, emailed to the owner | yes | yes | yes |
| The user pool's email (a forgotten password's code, and a changed email's) | Cognito's own (50 a day) | Cognito's own | Cognito's own |
| Account and region | may come from the CLI's profile | must be named | must be named |

All three can share one AWS account (the business account 976033325938): their names never
collide. A separate account for prod is the stronger isolation (a dev mistake can't touch prod
data); see the decisions in [deployment.md](deployment.md).

### Logs

The functions log JSON through Lambda's JSON log format: one line a request with its route,
status, time and API request id, and errors. Never a request's body or headers: the logger
takes only plain fields, and a field named for a credential (token, authorization, password,
secret, cookie, body, SSN, license) is written as `[redacted]` (`backend/src/lib/log.ts`).

The API's access log has a line a request: request id, time, route, status, latency, response
length, source IP, user agent, the caller's user id, any authorizer error and Lambda's status for
the call. No header, token or body. A function's own error is in its log, not this one: API
Gateway writes its integration error message unescaped, which would break the line's JSON.

### How `infra/` is laid out

One construct a feature area, each in its own file, so a phase changes its own file and the
stack's one line that adds it (`infra/lib/backendStack.ts`):

| File | Construct | What it holds |
| --- | --- | --- |
| `data.ts` | `Data` | The table, and the fingerprint secret its keys are made with |
| `auth.ts` | `Auth` | The user pool, its pre sign-up trigger, the desktop app's and the phone app's clients, and the `owners` group |
| `api.ts` | `Api` | The HTTP API, its stage, access logs, alarm, the Cognito authorizers (the desktop app's, and the phone app's for its routes), CORS for the phone app's page, and `GET /health`; `route()` adds a feature's route |
| `account.ts` | `Account` | `GET /me` (the account's state, the trial), `POST /trial/signups` (the trial's sign-ups) and `POST /terms` |
| `devices.ts` | `Devices` | Devices and the session (Phase 5): register, list, remove; the session lease, and its takeover |
| `sites.ts` | `Sites` | The site catalog (Phase 6): its KMS key, bucket, `GET /sites` and the publisher role; and profile claims (Phase 5, of measure 7) |
| `admin.ts` | `Admin` | The owner's testers: invite, list, cancel (`/admin/testers`) |
| `distribution.ts` | `Distribution` | Installers and updates (Phase 7): the downloads bucket and its CloudFront distribution |
| `payments.ts` | `Payments` | Stripe (Phase 8): checkout, the portal, the webhook and its secret |
| `dataRights.ts` | `DataRights` | The account's data: `GET /account/data` and `DELETE /account` ("Your data, as built") |
| `phones.ts` | `Phones` | The phone companion: the relay (a WebSocket API and its stage), its `$connect` and `$disconnect`, and the `/phone` routes, the computer's and the phone app's ("The phone companion, as built") |
| `github.ts` | `Deployer`, `Releaser` | GitHub Actions' deployer and releaser roles, and the OIDC trust they and the catalog publisher share (`gitHubPrincipal`: the repository's environment, run from master) |
| `feature.ts` | `BackendFunction`, `InlineRole` | A function with its own log group and role, for any feature; the role's grants one inline policy of its own |

A feature adds a route with a function and its grants:

```ts
const register = new BackendFunction(this, "Register", { ...props, handler: "devicesRegister", description: "POST /devices/register" });
props.data.table.grantReadWriteData(register.role);
props.api.route("POST", "/devices/register", register.function);
```

The table's, user pool's, app client's, secret's and downloads bucket's CloudFormation logical
ids are fixed (`Table`, `FingerprintSecret`, `UserPool`, `DesktopClient`, `PhoneClient`, `PaymentWebhookSecret`, `DownloadsBucket`),
whichever construct they sit in: a changed logical id would make CloudFormation create new, empty
ones. A test holds them.

## DynamoDB design

One on-demand table, keyed `PK` and `SK`, with one overloaded global secondary index `GSI1`
(`GSI1PK`, `GSI1SK`) and time to live on `expiresAt`. One table because every authorization
question is about one account, and a single query on the account's partition answers it.

| Entity | PK | SK | GSI1PK | GSI1SK | Attributes |
| --- | --- | --- | --- | --- | --- |
| User (the account) | `USER#<sub>` | `ACCOUNT` | `CUSTOMER#stripe#<customerId>` once a customer exists | `USER#<sub>` | `createdAt`, `activeDevices` (the `ACTIVE` devices, and `PENDING` ones left from before codes were dropped) and `activeProfiles` (counters), `recentSwaps` (the last 30 days' removals of active devices, their times), `recentPersonSwaps` and `recentCorrections` (the last 30 days' person swaps and name corrections, `POST /profiles/claim`), `recentSiteRequests` (the last day's site requests, `POST /site-requests`), `profileSalt`, `termsVersion`, `termsAcceptedAt`, `reviewRequired`, `signedOutAt` (the last password reset: older access tokens are refused), `deletedAt` (its owner deleted the account: the item is then all that is left, a day, refusing every token: "Your data, as built"), `disabledAt`, `disabledReason`, `disabledBy` (an administrator's, with the admin script), `providerCustomerId`, `referralCode` (its own, made at its first `GET /me` with the terms accepted), `computers` (a string set of the `TRIALCOMPUTER#` keys of every computer `GET /me` was asked from: a referral between accounts that share one is refused), `version`. The plan isn't kept here: it is the subscription's, or the trial's |
| Terms acceptance | `USER#<sub>` | `TERMS#<version>` | | | `acceptedAt`, `installationId`, `network`: one an accepted version, kept as the record |
| Trial | `USER#<sub>` | `TRIAL` | | | `plan` (`pro`), `startedAt` (the server's time), `signups` (30), `signupsUsed`, `usedUpAt` (when its last was taken), `installationId` it started on, `computer`: the key of the computer's `TRIALCOMPUTER#` claim. One from the 24-hour trial before (`endsAt`, no `signups`) is a trial of 30, none taken: its `endsAt` is read by nothing, as is a `profile` from when the trial was for one profile |
| Trial sign-up | `RUNS#<sub>` | `TRIALSIGNUP#<site>#<person>` | | | A sign-up the trial took (`POST /trial/signups`): `profile`, `person`, `takenAt`. `<site>` is the app's code of the profile and the site (opaque, as a run's), and `<person>` the person's id (their claim's), so running it again takes none, but the profile edited into another person takes one of its own. A `TRIALSIGNUP#<site>` from before people were kept is read by nothing. In the runs partition, which the account's query never reads |
| Trial computer | `TRIALCOMPUTER#<key>` | `CLAIM` | | | `userId` (the account whose trial it was), `claimedAt`. `<key>` is the backend's HMAC-SHA256 of the app's machine key with the fingerprint secret, base64url: never the machine id, nor the app's key of it. Kept after an account goes (the privacy policy's trial records) |
| Subscription | `USER#<sub>` | `SUBSCRIPTION` | | | `provider` (stripe; `admin` for a test's), `providerSubscriptionId`, `status` (`ACTIVE`, `PAST_DUE`, `CANCELLED`, `EXPIRED`), `plan`, `interval` (`month`, `year`: its price's; none on an item written before yearly Pro, all monthly, nor on Run's), `currentPeriodEnd`, `cancelAtPeriodEnd`, `pastDueSince` (the first failed payment, which the grace runs from), `followedBy` (`run`, for a Pro the account moved to Run from: Run's from its end), `lastEventAt`. OneProfile Run's is a card saved and no subscription: `ACTIVE`, `plan` `run`, no `providerSubscriptionId` |
| Plan entitlements | `PLAN#<plan>` | `ENTITLEMENTS` | | | `maxDevices`, `maxProfiles`, `swapsPer30Days` (Pro: 2, null for any number, 2; Run: 1, null, 2; null set by the admin script's `none`), seeded from `backend/src/lib/plans.ts` the first time a plan is asked for; `updatedBy`, `updatedAt` once changed. A `PLAN#starter` item from before stays, read by nothing, as does a `trialHours` from the 24-hour trial; a `PLAN#pro` seeded before with 2 people is set to none (`plan pro --max-profiles none`) |
| Account entitlements | `USER#<sub>` | `ENTITLEMENTS` | | | Overrides of the plan's: any of the above, `grantedBy`, `grantedAt`, `reason`. `maxProfiles` and `maxDevices` are the owner's to set from the Admin panels too (`POST /admin/accounts/{userId}/limits`, `reason` "set from the Admin panel"; docs/profile-limits.md) |
| Tester grant | `USER#<sub>` | `TESTER` | `TESTERS` | `USER#<sub>` | The owner's grant of free Pro-level access: `grantedBy` (the owner's user id), `grantedAt`, `endsAt` (none: until cancelled), `cancelledAt`, `cancelledBy`. Read with the rest of the account at every request |
| Business invitation | `USER#<sub>` | `BUSINESS` | `BUSINESS` | `USER#<sub>` | The owner's invitation to OneProfile Business: `invitedBy` (the owner's user id), `invitedAt`, `priceCents` (the monthly price agreed), `priceId` (Stripe's price of it, the account's own), `note` (the owner's, never shown to the account), `priceChangedAt`, and once the owner ended it `endedAt`, `endsAt` (then, or the paid period's end) and `endedBy`. Read with the rest of the account at every request |
| Audit record | `AUDIT` | `<time>#<uuid>` | | | Who changed an account's role, and when: `at`, `actor` (the owner's user id, or the operator's AWS identity for the admin script's), `action` (`tester.invite`, `tester.grant`, `tester.cancel`, `owner.add`, `owner.remove`, `business.invite`, `business.price`, `business.end`, `limits.set`), `target` (the account's user id), `endsAt`, `invited`, `priceCents` (a Business price), `ending` (`now` or `period_end`), `maxProfiles` and `maxDevices` (the owner's limits as set, with an invite or alone: a number, `none` or `plan`). Kept, never changed |
| Device | `USER#<sub>` | `DEVICE#<installationId>` | `INSTALLATION#<installationId>` | `USER#<sub>` | `status` (`ACTIVE`, `REMOVED`; `PENDING` only for one left from before codes were dropped, which became `ACTIVE` at its next registration), `platform`, `appVersion`, `label`, `registeredAt`, `verifiedAt` (when it became `ACTIVE` for its current sign-in), `lastSeenAt`, `removedAt`, `cognitoDeviceKey`: the Cognito device (the access token's `device_key`) of the sign-in that last registered it, the only one that may use it; `computer`: the `TRIALCOMPUTER#` key of the computer it last registered from (none on one from before they were kept); `replacedBy`: for one removed as another installation on its computer registered, that installation |
| Device swaps | (no item of their own) | | | | The account's `recentSwaps` holds the limit; each removed `DEVICE#` item, `REMOVED` with its `removedAt`, is the history |
| Session lease | `USER#<sub>` | `LEASE` | | | `installationId` (the one holding it), `sessionId` (the holding: the same while that installation keeps it), `acquiredAt`, `renewedAt` (when it was last seen), `leaseUntil` (5 minutes on from each renewal), `expiresAt` (a day after `leaseUntil`: its time to live), and once taken over, `takenOverFrom` (the installation it was taken from, told so at its next request) and `takenOverAt` |
| Profile claim | `USER#<sub>` | `PROFILE#<key>` | | | A person of the plan's: `claimedAt`, `installationId`, `partial` (claimed without the date of birth or SSN, or one of them) with its `parts` (which of them it has), `profile` (the app's code of the profile that claimed it last, as `POST /runs` has it), `person` (the person's id, kept through every move of the claim; on a claim from before, its key), `anchor` (for a whole identity, the backend's HMAC of the app's fingerprint of the date of birth and SSN alone), `anchors` (the same of its name with its date of birth, and with its SSN), `draft` (claimed by a save of the profile's details and not run since: its removal gives it back, docs/profile-limits.md); `<key>` is the app's fingerprint keyed again with the backend's secret ("Licensing and sharing") |
| Use signal | `USER#<sub>` | `SIGNAL#<time>` | | | `installationId`, `network` (a hash of the source address's /24 or /48), `country`, `expiresAt` (30 days) |
| Webhook event | `WEBHOOK#stripe#<eventId>` | `EVENT` | | | `created` (Stripe's time of it), `receivedAt`, `expiresAt` (30 days) |
| Run usage | `USER#<sub>` | `USAGE` | | | OneProfile Run's runs of the calendar month (UTC) that were charged and began: `periodEnd` (the first moment of the next month), `runs`, `cents` (what they were charged, after promo codes and credits; none on a month counted before them, each then Run's price), `lastRunAt`. Read with the account (access pattern 1), for `GET /me`'s count |
| Run | `RUNS#<sub>` | `RUN#<runId>` | | | A run a Run account started (`POST /runs`): `kind` (`yolo` or `site`), `startedAt` (the server's time of its first request: its 24 hours start then), `state` (`charging`, `confirming` (its bank asked the customer to confirm), `paid`, `begun`, `declined`, `refunding`, `refunded`, `abandoned`, or `retry`), `retryOf` (the charged run a retry is part of), `amountCents` (what is charged), `listCents` (Run's price), `promotion` (the promo code that took `offCents` off, and `once` where that used it), `creditCents` (the referral credits it took), `paymentIntentId`, `confirmation` (Stripe's page for the bank's confirmation: `sessionId`, `url`, `expiresAt`), `paidAt`, `begunAt`, `declined` (`code`, `message`), `refundedAt`, `refundReason` (`start_failed`, `never_began`, `charge_unfinished`), `refundDetail` (the app's words), `refundId`, `abandonedAt`, `expiresAt` (400 days). A partition of its own, so the account's query never reads the runs |
| Run's cover | `RUNS#<sub>` | `COVER#<startedAt>#<runId>` | | | What a charged run covers for 24 hours, as the app's codes (opaque: HMACs with a key that never leaves the computer): `kind`, `profile`, `person` (its person's id), and for a site run alone `site`; a pass covers every start of its profile while it is the same person, a site alone that site. Deleted when the run is refunded. `expiresAt` (48 hours) |
| Site request | `SITEREQUESTS` | `REQUEST#<domain>#<sub>` | | | An account's request of a site to add (`POST /site-requests`): `userId`, `name`, `url`, `domain`, `note`, `at` (when last asked), `firstAt`. One an account and domain: asking again changes it |
| Requested domain | `SITEREQUESTS` | `DOMAIN#<domain>` | | | `domain`, `name` (the first request's), `count` (the accounts that asked), `firstAt`, `lastAt`, `status` (`new`, `planned`, `added`, `declined`: the owner's), `statusChangedAt`, `statusBy` (the owner's user id) |
| Problem report | `REPORTS` | `REPORT#<at>#<reportId>` | | | The index of a report sent with Report a problem (`POST /reports`, `POST /reports/signed-out`): `reportId`, `at`, `userId` (null signed out), `installationId`, `version`, `environment` and `platform`/`os` (the app's), `note`, `bytes`, `logs` (their names). The report whole is the reports bucket's `reports/<reportId>.json`. `expiresAt` (90 days, as the object's lifecycle rule) |
| Report limit | `REPORTLIMIT#<kind>#<id>` | `DAY#<YYYY-MM-DD>` | | | A UTC day's reports by an `account`, an `installation`, a `network` (its hash) or everyone `signed-out` (`all`): `count`, `expiresAt` (a day after its day) |
| Site's day of outcomes | `SITEOUTCOMES` (a test run's: `SITEOUTCOMES#TEST`) | `DAY#<YYYY-MM-DD>#SITE#<siteId>` | | | How a site's runs ended that UTC day (`POST /site-outcomes`), of no account: `siteId`, `day`, `made`, `exists`, `ready`, `skipped`, `failed`, `needsYou` (counts, added), `category_<category>` (its problems, added), `sample0` to `sample4` (a recent reason each: `at`, `kind`, `category`, `reason`, `appVersion`, `platform`, `catalog`), `lastAt`, `lastCatalog`, `expiresAt` (30 days after its day) |
| Site outcomes counted | `SITEOUTCOMELIMIT#<sub>` | `DAY#<YYYY-MM-DD>` | | | How many outcomes the account's apps sent that UTC day: `count` (10,000 at most), `expiresAt` (a day after its day) |
| Open run | `OPENRUNS` | `<startedAt>#<sub>#<runId>` | | | A run whose money is at stake (its charge not settled, or charged and not begun): `userId`, `runId`, `startedAt`; deleted when it begins, is refused, refunded or given up. The hourly sweep reads those a day old. `expiresAt` (30 days, a backstop) |
| Referral code | `REFERRALCODE#<code>` | `CODE` | | | `userId` (the account whose code it is), `createdAt`: put with the account's `referralCode`, each on condition there was none |
| Referral | `USER#<sub>` | `REFERRED` | | | The friend's code the account entered (`POST /referrals/claim`): `referrerId` (the friend's account), `code`, `referredAt`, `state` (`PENDING`, `CREDITED`, `REFUSED`), `paidAt` (its first payment kept), `settledAt`, `reason` (a refusal's: `same_computer`, `same_payment_method`, `own_code`). Read with the account |
| Referral owed | `OWEDREFERRALS` | `<paidAt>#<sub>` | | | A referral whose first payment was kept and whose friend isn't credited yet: `userId`, `paidAt`; deleted as it is settled. The hourly sweep reads them all. `expiresAt` (90 days, a backstop) |
| Credits | `USER#<sub>` | `CREDITS` | | | The account's referral credits, in US cents: `balanceCents` (what is left), `earnedCents`, `referrals`. Read with the account |
| Credit used on an invoice | `RUNS#<sub>` | `CREDITUSE#<invoiceId>` | | | Credits taken for a Pro or Business invoice: `invoiceId`, `customerId`, `cents`, `at`, and once on the Stripe customer's balance, `balanceTransactionId`. In the runs partition, which the account's query never reads |
| Promo code redeemed | `USER#<sub>` | `PROMOTION#<promotionCodeId>` | | | A promo code the account redeemed for Run's runs (`POST /promotions/redeem`), as Stripe's said then: `code`, `percentOff` or `amountOffCents`, `duration` (`once`, `repeating`), `months`, `redeemedAt`, `until` (a repeating one's end), and for a once one, `usedBy` (the run that used it) and `usedAt`. Read with the account. One with its key alone (a once code given back after it was replaced) is read by nothing |
| Promo code's runs | `PROMO#<promotionCodeId>` | `COUNT` | | | `code`, `runRedemptions`: the Run accounts that redeemed it, counted with Stripe's own against its most |
| Phone pairing offer | `PHONE#<sub>` | `PAIRING` | | | A computer's offer to pair a phone (`POST /phone/pairing`), the account's one: `pairId`, `installationId` (the computer's), `computer` (`label`, `platform`), `key` (its ECDH P-256 public key) and `proof` (of the code it shows), `createdAt`, `expiresAt` (10 minutes), and once a phone answered, `phone` (`key`, `proof`, `label`, `platform`, `deviceKey`: its sign-in's Cognito device, `answeredAt`) |
| Paired phone | `PHONE#<sub>` | `PAIR#<pairId>` | | | `pairId`, `installationId` (the computer it is paired with), `computer`, `phone` (`label`, `platform`), `phoneDeviceKey` (the Cognito device of the phone's sign-in, the only one whose token is the pair's), `pairedAt`. No key: the pair's keys are the computer's and the phone's alone |
| Relay connection | `PHONE#<sub>` | `CONN#<connectionId>` | | | A computer's or a phone's connection to the relay: `connectionId` (API Gateway's), `side` (`computer`, `phone`), `installationId` (a computer's) or `pairId` (a phone's), `connectedAt`, `expiresAt` (3 hours: API Gateway closes a connection after 2) |
| Relay connection's lookup | `RELAYCONN#<connectionId>` | `CONNECTION` | | | `userId`, `connectionId`, `expiresAt`: which account a connection is, for its `$disconnect`, which names only the connection |
| Relay ticket | `TICKET#<hash>` | `TICKET` | | | A ticket to connect to the relay with, once, for 60 seconds (`POST /phone/relay/ticket`, `POST /phone/app/ticket`): `userId`, `side`, `installationId` or `pairId`, `expiresAt`. `<hash>` is the SHA-256 of the ticket (32 random bytes, base64url), which is never kept |
| Ticket given | `PHONEUSE#<sub>` | `TICKET#<hash>` | | | `expiresAt`: the reference by which the account's deletion and its data find its tickets |
| Phone requests counted | `PHONEUSE#<sub>` | `LIMIT#<scope>#<window>` | | | A rate limit's window (`pairing`, `phonePairing`, `ticket:<installation or pair>` an hour; `send:<pairId>:<side>` a minute): `count`, `expiresAt` (its window's end). In a partition of their own, so the phone partition each request reads stays small |

`<sub>` is the Cognito user id; `<plan>` is `pro` or `run`. The `VERIFY#` and `TAKEOVER#`
codes of before codes were dropped (and the account's `recentCodes`) are read by nothing; each
code's `expiresAt`, 10 minutes after it was sent, has the table's time to live tidy it away. GSI1 holds only the items that
set `GSI1PK` (devices, accounts with a customer, tester grants, Business invitations): a sparse index.

Access patterns:

1. **Everything about an account, to authorize a request** (`GET /me`, a device check): one
   consistent `Query` on `PK = USER#<sub>`. It returns the account, trial, subscription,
   entitlements, devices, lease and profile claims together (signals are read apart, by their
   range of `SK`), and a `GetItem` of the plan's `PLAN#` entitlements (`PutItem` of the code's
   defaults with `attribute_not_exists(PK)` the first time, which never overwrites one written).
2. **A start of the trial, once per account and once per computer**: `TransactWriteItems` putting
   `TRIAL` and the computer's `TRIALCOMPUTER#<key>` claim, each with `attribute_not_exists(PK)`,
   with the server's clock for `startedAt`, its 30 `signups` none used. Both or neither: a second attempt for the
   account fails on its `TRIAL`, and another account's on the computer's claim, so no client can
   restart its trial, and deleting the app's data (a new installation) doesn't get another.
   **Taking one of its sign-ups** (`POST /trial/signups`): `TransactWriteItems` putting the site's
   `TRIALSIGNUP#<site>` with `attribute_not_exists(PK)`, and raising the `TRIAL`'s `signupsUsed`
   from the count read (its `profile` set the first time, `usedUpAt` with the last) on condition the
   count is still that and the profile the same. A site taken before fails on its item (taken
   before: none used); another request's sign-up between the read and the write fails the count,
   and the request reads again. So two sign-ups at once never take past 30.
3. **Registering a device within the plan's limit**: `TransactWriteItems` putting the `DEVICE#`
   item `ACTIVE` (`attribute_not_exists`, or for a removed one coming back, on condition it is
   `REMOVED`), and adding 1 to the account's `activeDevices` on condition that it is below the
   limit and that the account's `version` is the one read. Counting with a query and then writing
   would let two installations registering at once both pass. A device that holds one of the
   plan's already, taken by a new sign-in (or a `PENDING` one left from before codes were dropped),
   is an `UpdateItem` making it `ACTIVE` and bound to the new sign-in, on condition that its status
   and Cognito device are still the ones read. A new one on a computer an `ACTIVE` device of the
   account is on (its `computer`) replaces it in the same transaction instead: that device marked
   `REMOVED` on condition it is still `ACTIVE`, and the account's `version` raised with
   `activeDevices` as it was (the limit not the condition, as the computer held one already).
   Active devices on the same computer as another, from before devices kept theirs, are tidied by
   one transaction marking all but one `REMOVED` (each still `ACTIVE`) and lowering `activeDevices`
   by as many, at the account's `version`.
4. **Removing a device, within the month's swaps**: one transaction marking the device
   `REMOVED` (on condition of its status as read), subtracting 1 from `activeDevices`, setting
   `recentSwaps` (pruned to the last 30 days, with this removal for an active device) on condition
   of the account's `version`, so the swaps counted from it are the ones there.
5. **Which account an installation is registered to** (support; a second trial from the same
   installation): `Query` on `GSI1` with `GSI1PK = INSTALLATION#<id>`.
6. **A payment webhook's account**: `Query` on `GSI1` with `GSI1PK = CUSTOMER#stripe#<customerId>`,
   the customer the backend made for the account at its first checkout and linked to it (an
   `UpdateItem` of the account's `providerCustomerId` and GSI1 key, on condition it has none or
   the same); for a customer linked to none, the checkout's user id (Stripe's
   `client_reference_id`, also in the subscription's metadata), which is then linked.
7. **Ignoring a webhook's retries**: one `TransactWriteItems` putting `WEBHOOK#stripe#<eventId>`
   with `attribute_not_exists` and the `SUBSCRIPTION` item on condition that its `lastEventAt` is
   still the one read; the event's item expires after 30 days. An event seen before writes
   nothing; one older than the subscription's `lastEventAt` is only recorded, so out-of-order
   deliveries can't move it back; and two at once can't undo each other.
8. **Taking or renewing the session lease**: `PutItem` of `LEASE` on condition that there is
   none, or it is this installation's, or its `leaseUntil` has passed. Otherwise the app is told
   "in use on another computer". Every process of one installation (the app, a spool runner,
   command-line runs) passes the condition, so their renewals never conflict, however many come at
   once; a renewal keeps the holding's `sessionId`, `acquiredAt` and `takenOverFrom`. **Taking it
   over** is a `PutItem` of `LEASE` (with `takenOverFrom` and `takenOverAt`) on condition that its
   `sessionId` is still the holding read (renewals keep it), or none is running. Giving the session
   up is a `DeleteItem` on condition that this installation holds it.
9. **Claiming a profile within the plan's limit**: as a device, a transaction putting `PROFILE#`
   (`attribute_not_exists`) and adding 1 to `activeProfiles` below the limit; which of the two
   failed says whether it was claimed before or the plan's are all claimed. A claim moved to another
   key, `activeProfiles` as it was, is one transaction deleting it (on condition it is still as
   read: partial or not, and claimed last by the same profile, `#partial` and `#profile` aliased as
   DynamoDB reserves both) and putting the new key (`attribute_not_exists`): a partial claim
   completed (`replaces`), a person's name corrected, or a person swapped; a correction or a swap
   also sets the account's `recentCorrections` or `recentPersonSwaps` on condition of its `version`,
   so two at once can't both pass the 30 days' limit. The same person claimed from another profile
   is an `UpdateItem` of its `profile`.
11. **Accepting the terms**: a transaction putting `TERMS#<version>` and setting the account's
    `termsVersion` and `termsAcceptedAt`.
10. **Recent use, for unusual-use checks**: `Query` on `PK = USER#<sub>` with
    `SK BETWEEN SIGNAL#<a day ago> AND SIGNAL#<now>`.
12. **The owner's testers**: `Query` on `GSI1` with `GSI1PK = TESTERS`, each grant's account its own
    key's. A grant and its `AUDIT` record are one `TransactWriteItems`; cancelling is an update on
    condition that the grant exists and isn't cancelled, with its record, in another.
12b. **The owner's Business accounts**: `Query` on `GSI1` with `GSI1PK = BUSINESS`, each
    invitation's account its own key's, and each account's partition for its subscription. An
    invitation and its `AUDIT` record are one `TransactWriteItems`, on condition that there is none
    whose access still runs (`endsAt` past); a price change is an update on condition that the
    price is still the one read and the invitation isn't ended, an end one on condition that it
    ends no sooner already, each with its record.
13. **The records of role changes**, newest first: `Query` on `PK = AUDIT`, `ScanIndexForward`
    false (the admin script's `audit`).
14. **Whether a run is a retry**: `Query` on `PK = RUNS#<sub>` with `SK BETWEEN COVER#<a day ago>
    AND COVER#~` (the charged runs of the last 24 hours and what they cover), and a consistent
    `GetItem` of `RUN#<runId>` (the same run said again).
15. **Charging a run, and its life after**: one `TransactWriteItems` puts `RUN#<runId>`
    (`charging`, with `attribute_not_exists`, so a run is started once) and its `OPENRUNS` item.
    Each step after is one `TransactWriteItems` on condition of the run's state as read
    (`runs.ts`, `Transition`): its payment's id recorded before the payment is confirmed; `paid`
    with its `COVER#` put; `confirming`; `declined` with its `OPENRUNS` item deleted; `begun` with
    its `OPENRUNS` item deleted and the account's `USAGE` put on condition its `periodEnd` and `runs`
    are the ones read, so two requests of one run count it once, and two runs at once both;
    `refunding`, then `refunded` with its `COVER#` and `OPENRUNS` items deleted; `abandoned`.
16. **The runs to settle**: `Query` on `PK = OPENRUNS` with `SK < <a day ago>`, oldest first, up
    to 100 an hour (the sweep); each run read again before it is settled.
17. **A site requested**: a consistent `GetItem` of the account's `REQUEST#<domain>#<sub>`, then one
    `TransactWriteItems`: the account's `recentSiteRequests` set on condition of its `version` (so
    two at once can't pass the day's 5), the request put (`attribute_not_exists`, or on condition
    its `at` is the one read), and the domain's item updated (`ADD count 1` the account's first
    time, its `status` and `firstAt` set only if absent). **The owner's list**: a consistent `Query`
    on `PK = SITEREQUESTS`; a status, an `UpdateItem` of the domain on condition it exists.
18. **The owner's dashboard** (`GET /admin/overview`, `GET /admin/runs`, `GET /admin/customers`): a
    parallel `Scan` of the whole table in 4 segments, filtered to the items an account's state is
    worked out from (`ACCOUNT`, `TRIAL`, `SUBSCRIPTION`, `TESTER`, `BUSINESS`, `USAGE`, `DEVICE#`),
    the `RUN#` records and the `TRIALSIGNUP#` items (of which only `takenAt` is read), with the user
    pool's listing for emails and sign-up times.
19. **A referral**: its code made with the account's, a `TransactWriteItems` putting
    `REFERRALCODE#<code>` and setting the account's `referralCode`, each on condition there was
    none; entered, a `PutItem` of `REFERRED` (`attribute_not_exists`); its first payment marked, a
    transaction setting its `paidAt` (on condition it is `PENDING` without one) and putting its
    `OWEDREFERRALS` item; settled, a transaction setting its `state` (on condition it is still
    `PENDING`), deleting the `OWEDREFERRALS` item and, credited, adding the credit to the friend's
    `CREDITS` (`ADD`, which makes the item the first time). So a friend is credited once a
    referral, however many payments or sweeps meet it.
20. **A charge's codes and credits**: a run's record put (access pattern 15) in one
    transaction with, for a `once` code, its `PROMOTION#` item's `usedBy` set on condition it has
    none, and for credits, `CREDITS`' `balanceCents` lowered on condition it has them; a run settled
    with no money kept gives them back in its own transaction (`usedBy` removed, the credits added).
    An invoice's credits: a transaction putting `CREDITUSE#<invoiceId>` (`attribute_not_exists`)
    and lowering `balanceCents` on condition it has them.
21. **A promo code redeemed for Run**: a transaction putting the account's `PROMOTION#` item
    (`attribute_not_exists`) and adding 1 to the code's `PROMO#` count on condition it is below its
    room (its most, less Stripe's own redemptions), so two accounts redeeming its last at once can't
    both pass it.
22. **A problem reported**: one `TransactWriteItems` adding 1 to each of the day's `REPORTLIMIT#`
    counters it counts against, each on condition it is below its most (so two at once can't pass
    it), and putting its `REPORT#` item (`attribute_not_exists`); then its object put in the
    reports bucket, the item deleted again where that fails. **The owner's list**: a `Query` on
    `PK = REPORTS`, newest first, 200 at most; a report whole is its object, read by its id.
23. **The phone companion's checks** (each `/phone` route, the relay's `$connect`): the account's
    query (access pattern 1), and one consistent `Query` on `PK = PHONE#<sub>`: the offer, the
    pairs and the connections. A rate limit is an `UpdateItem` of its window's counter in
    `PHONEUSE#<sub>` (`ADD count 1`, on condition it is below its most). **An offer answered** is an
    `UpdateItem` on condition it is the one the phone read, unanswered and not expired; **the pair
    made**, one `TransactWriteItems` deleting the offer (on condition it is that answered one),
    putting `PAIR#<pairId>` (`attribute_not_exists`) and deleting the phone's pair before. **A
    ticket** is a `TransactWriteItems` putting `TICKET#<hash>` (`attribute_not_exists`) and its
    reference in `PHONEUSE#<sub>`; **taken** at `$connect`, a `DeleteItem` on condition it hasn't
    expired (`ALL_OLD`: what it lets connect), so it connects once. **A connection** is one
    transaction putting `CONN#` and `RELAYCONN#`; at `$disconnect`, `RELAYCONN#` deleted
    (`ALL_OLD`: its account) and then its `CONN#`.
24. **A site's outcomes told**: an `UpdateItem` of the account's `SITEOUTCOMELIMIT#` day
    (`ADD count`, on condition it stays within its most), then one `UpdateItem` a site of its
    day's item (`ADD` the counts and categories, `SET` its samples' slots), made where it is the
    day's first. **The Site problems panel**: a `Query` on `PK = SITEOUTCOMES` (or `#TEST`) from
    `DAY#<30 days ago>`, every page.

Time to live only tidies expired items away (it can lag by hours); every check compares times
itself (`leaseUntil`, a code's `expiresAt`), so nothing depends on when an item is deleted.
The one scheduled job is the runs sweep (access pattern 16), which refunds money taken for a run
that never started; no account's state depends on it.

Only the owner's dashboard scans the table (access pattern 18), at a click of theirs: about a
read unit for every 8 KB of the table, which at a few thousand accounts is cents a month and a
second or two. Past that, a summary item kept as accounts change would replace the scan.

### Account states

The state is worked out by the backend at each request, from the items above and the server's
clock; nothing trusts the app's clock or the app's view of its own state, and nothing needs a
scheduled job to end trials or subscriptions.

| State | When | May use the app |
| --- | --- | --- |
| `TRIAL` | A trial with sign-ups left (or whose last was taken within the hour), and no paid subscription | yes: sign-ups and simple sign-ups, any number of profiles |
| `ACTIVE` | The provider says the subscription is paid | yes |
| `PAST_DUE` | A renewal payment failed and the provider is retrying | yes, for 3 days from the first failed payment (`pastDueSince`), then no |
| `CANCELLED` | Cancelled, with the paid period not over | yes, until `currentPeriodEnd` |
| `EXPIRED` | The trial's sign-ups are used, the paid period is over, or there was neither | no |
| `DISABLED` | An administrator turned the account off (abuse, a chargeback), or unusual use set it aside for review | no |
| `OWNER` | The owner's account: its token's `owners` group ("The owner and testers, as built") | yes, with no plan or limits |
| `TESTER` | A tester's, while the owner's grant runs | yes, as Pro |

`DISABLED` wins over everything, then the owner's account, then a running tester grant, then
OneProfile Business (a Business subscription whose invitation no longer runs is `EXPIRED`,
`business_ended`; a running invitation with no Business subscription on is `EXPIRED`,
`business_invited`, over any trial or other plan), then the subscription, then the trial; an
account whose tester grant is over, with nothing else, is `EXPIRED` (`tester_ended`). `reviewRequired` (from
unusual use, below) isn't a state: the account keeps its state, and the next device to use it
is checked again first (how is planned with the checks).

As built (`backend/src/lib/accountState.ts`, a pure function of the items and the time, tested at
every boundary): a subscription, when there is one, decides alone (`ACTIVE`; `PAST_DUE` with
access until `pastDueSince` plus 72 hours, then without; `CANCELLED` with access until
`currentPeriodEnd`, then `EXPIRED`; `EXPIRED`); without one, the trial (`TRIAL` while its
`signupsUsed` is below its `signups`, and until `usedUpAt` plus `TRIAL_FINISH_MINUTES` (60) once
they are all taken, then `EXPIRED`); with neither, `EXPIRED`. A time or count that isn't one, or a
status no rule knows, gives no access. A boundary is exclusive: at `usedUpAt` plus the hour itself
the trial is over. Each answer carries
why (`account.access.reason`, api-contract.md), and every later route refuses with it.

## The app's API layer

Every call the app makes to its backend goes through `src/main/api/`, in the main process. The
renderer never calls the API and never sees a token.

| Module | What it does |
| --- | --- |
| `config.ts` | The backend the build was made for. `PQ_ENV` when the app is built (dev by default) picks an entry of `config/backend.json`, which `build.mjs` puts in the bundle; the other environments' entries stay out of it. Checked as the app runs: https only (plain http only for this computer, in tests), ids of the right shape. No URL is written anywhere else. |
| `apiClient.ts` | `fetch` with a time limit (10 s), and up to 2 retries for a GET that failed on something passing (no connection, no answer in time, 429, 502, 503, 504), with a growing wait or the Retry-After; a POST is never retried, but for one refused `403 session_required`, which did nothing: the session is taken, and it is asked once more. Redirects are refused. Errors are typed (`network`, `timeout`, `aborted`, `http` with the status and the backend's error code, `invalid-response`) and never hold a token, the host or a body. It sends the access token as a Bearer `Authorization`, and logs nothing. |
| `contract.ts` | The requests' and answers' shapes, from [api-contract.md](api-contract.md). |
| `authService.ts` | Signing in to the OneProfile account ("Signing in" below): the session, its steps, and the access token, refreshed before it expires. |
| `../shared/cognito.ts` | The user pool's API over `fetch` (no AWS credentials: the client's own calls), its errors typed by Cognito's exception name. In `src/shared/`, as the phone app signs in with it too. |
| `../shared/srp.ts` | SRP-6a as Cognito does it, for the password and for a remembered device, over `Uint8Array` and a SHA-256 of its own (`src/shared/sha256.ts`), so the phone's browser runs it as the main process does; tested against vectors from AWS's own client (`test/srp-vectors.json`). |
| `terms.ts` | The terms' version, from `config/terms.json`, which the backend is built with too, and the documents' links under the build's `downloadsUrl`. |
| `subscriptionService.ts` | The account's state, plan and access from `GET /me`, for the Account card's status screens ("The account's status screens" below) and the access gate, which hears every answer; `unknown` while no one is signed in or offline. Asked again (`refresh`) after a request is refused for the account. |
| `accessGate.ts` | Whether the app opens: an account signed in that `GET /me` let in (a trial, a plan, the owner's or a tester's) within the last day, kept for the installation in `userData/access-check.bin` ("The sign-in screen and whose profiles" below). |
| `upgradeService.ts` | Where every Subscribe, Upgrade, Resubscribe, Fix payment and Manage button leads (Phase 8): `POST /billing/checkout` or `/billing/portal`, the page it answers opened in the system's browser, then `GET /me` asked again every few seconds for a while (and as the window comes back) until the plan changes. A build with no backend says "Subscriptions open soon" in their place. |
| `machineKey.ts` | This computer's machine key: an HMAC-SHA256 of the OS's machine id (IOPlatformUUID on macOS from `ioreg`, MachineGuid on Windows from the 64-bit registry, `/etc/machine-id` on Linux) with a key of the app's, read once a process. Sent as `X-Machine-Key` with every signed-in request; the id itself is never sent, kept or logged. |
| `deviceService.ts` | This installation's id: a random UUID made once in `userData/installation.json`, written whole (`files.ts`) with its lock held, as the app, a spool runner and command-line runs share userData. Sent as `X-Installation-Id` with every signed-in request. And the account's devices: register, list, remove (Phase 5). |
| `sessionService.ts` | The session lease (Phase 5, step 9): taken once this computer is one of the account's (at start and after a sign-in), renewed every `renewEverySeconds` (2 minutes) and kept through a moment offline, given up as the app quits or signs out; another computer's said with which it is, and "Use it here instead", which moves it here at once. Any process of the installation takes it the first time a route needs it. |
| `sitesService.ts` | A customer build's sites: the signed catalog from `GET /sites`, checked against the build's public key, kept encrypted for a day offline ("Phase 6, as built"). |
| `profileService.ts` | Profile claims against the plan's limit (Phase 6). |
| `testerService.ts` | The owner's testers: list, invite, cancel (`/admin/testers`), for the Admin view's Testers panel. |
| `statusService.ts` | Whether the backend answers, for the status line. |
| `phoneService.ts` | The computer's `/phone` routes: its offer to pair a phone, the phone's answer to it, its paired phones, unpairing one, its ticket to the relay and a sealed message to a phone. The rest of the phone companion is `src/main/phone/` ("The phone companion, as built"). |
| `backend.ts` | Puts them together, made the first time something asks. A new service is a file and a line here. |

`config/backend.json` is written by `infra/scripts/appConfig.ts` from a deploy's outputs
(deployment.md) and committed; until an environment is deployed its entry is `null`.

The renderer has one read-only call about the backend, `backendStatus()` (IPC `backend:status`):
the environment the app was built for and whether the API answers as it (`online` with its
version, `offline`, `unconfigured`, or `mismatch` when it answers as another environment), never
a URL or a token. The Account card shows it under a signed-in account. Its other calls are the
account's (`src/main/account.ts`, below), `getPlan()` (IPC `plan:get`, and `plan:status` pushed
after a refusal), the account's state and plan from `SubscriptionService`, for the card's status,
and `getUpgrade()` and `startUpgrade(action)` (IPC `upgrade:get`, `upgrade:start`), `UpgradeService`'s.

## Signing in (Phase 3)

Licensing is by account alone: a customer signs in with their email and password, and there are
no license keys. The recommendation for Phase 3 is **sign-up and sign-in inside the app**, with
Cognito's user pool API called from the main process, and the SRP protocol so the password is
never sent.

Why in the app rather than Cognito's managed login page in the browser (authorization code flow
with PKCE and a loopback redirect, as Gmail connects): the captain's decisions need screens of
the app's own.

- **The terms on the sign-up screen.** The terms of service and privacy policy are accepted at
  sign-up with a required checkbox and links. Cognito's managed sign-up page can't hold a custom
  checkbox, so with it the checkbox would sit on an app screen before the browser opens, and the
  customer would see two sign-up screens.
- **A new device**, and **"in use on another computer"**, are the app's screens either way; in the
  app they are one flow with signing in.
- **Removing a device revokes its sign-in.** Cognito's device tracking, which binds a refresh token
  to a device that can then be forgotten (`AdminForgetDevice`), works only with the API flows, not
  managed login.
- **No Cognito domain, no fixed loopback ports, no browser round trip.**

| | In the app, Cognito API with SRP (recommended) | Managed login, code flow and PKCE |
| --- | --- | --- |
| The sign-up screen | The app's, in its style, with the terms checkbox | Cognito's page in the browser; the checkbox on a screen before it |
| Screens to build | Sign up, sign in, forgotten password, a new password | None for Cognito's part |
| The password | Typed into the app (as the SSN already is), never sent: SRP proves it | Typed into Cognito's page; the app never sees it |
| Code in the app | SRP-6a for Cognito (BigInt and `node:crypto`, about 150 lines, no dependency) and the user pool API over `fetch` | A loopback listener and a token exchange |
| Cognito device tracking | Available | Not supported |
| Google sign-in or passkeys later | Their own work in the app | A user pool setting |
| Setup | Self sign-up on | A domain, OAuth on, fixed callback URLs |

### Phase 3, as built

Built as planned here, with the differences called out. Infrastructure (`infra/`):

- A forgotten password's reset signs out every computer on the account: the post confirmation
  trigger (`postConfirmation`) calls `AdminUserGlobalSignOut` and writes the ACCOUNT item's
  `signedOutAt`, and every route that reads the account refuses an access token issued before it
  (`401 signed_out`, `signedOutRefusal` in `src/lib/caller.ts`), which the app answers by signing
  out with why (`AuthService.signedOutByReset`).
- Self sign-up on, with no code emailed: the pre sign-up trigger (`preSignUp`,
  `backend/src/handlers/preSignUp.ts` and `src/lib/emailCheck.ts`) checks a new account's email,
  its shape (one `@`, a dot-atom local part, a domain of letters, digits and hyphens with a top-level
  one, RFC 5321's lengths) and its domain's DNS (MX records, or with none A or AAAA ones, as RFC
  5321's implicit MX; a null MX, RFC 7505, takes no email), its three lookups at once within a second
  a try, two tries, well inside the 5 seconds Cognito gives it. One that passes is confirmed with
  its email verified (`autoConfirmUser`, `autoVerifyEmail`), so a forgotten password can be reset
  to it; one that fails is refused with a code in brackets the app shows in its own words
  (`[email_syntax]`, `[email_no_domain]`, `[email_no_mail]`, or `[email_unchecked]` where DNS
  didn't answer), and no account is made. Accounts an administrator makes pass through as they
  are. The repository has no list of disposable domains, and none is added.
- The user pool's emails are a forgotten password's code and a changed email's, from Cognito's own
  sender in every environment (`COGNITO_DEFAULT`, 50 emails a day a pool, plenty for those;
  deployment.md, section 10). The emails say OneProfile.
- The account's email can be changed (the Account card's **Change email**, `POST /account/email`,
  `backend/src/lib/accountEmail.ts`), in `GET /me`'s function (no function more: the stack's
  resources are few): the password typed again (a sign-in of its own, within 5 minutes), the new
  address checked as a sign-up's is and refused where it is another account's (Cognito would
  otherwise email that account's owner a code, and refuse it only once entered), then Cognito's
  `UpdateUserAttributes`, with the user's own access token, emails a code to the new address alone.
  With `keepOriginal` the old address signs in until the code is entered (`VerifyUserAttribute`),
  so a change given up needs nothing undone; the Stripe customer's email follows it. Cognito's own
  resend (`GetUserAttributeVerificationCode`) would email the *old* address, so a new code is
  another `UpdateUserAttributes`. The sign-in goes on, its tokens valid; another computer learns
  the new email from its next refresh's ID token, and a sign-in finds its remembered device by the
  account's user id, so a new email (an administrator's change too) is still the same device.
- Device tracking on, always remembered (`ChallengeRequiredOnNewDevice` on, so a remembered device
  proves itself in place of an authenticator code), so each device's refresh token is bound to it.
  Confirmed on dev: once a device is forgotten (`AdminForgetDevice`), its refresh token is refused
  ("Invalid Refresh Token"), so removing a device (Phase 5) ends its sign-in.
- A sign-in's steps (a new password, an authenticator code) may take 10 minutes, not 3.
- `POST /terms` (records an acceptance) and `GET /me` gaining the account's terms: two functions,
  the first to use the table, each granted only the calls it makes (`me` reads its item; `terms`
  also writes).

Backend (`backend/`):

- The current terms version (`2026-10`) and where the documents are, in `config/terms.json`, the
  one place they are written: `legal/terms-of-service.html` and `legal/privacy-policy.html` under
  each environment's downloads URL (its CloudFront distribution, Phase 7), where the documents are
  published. The backend enforces the version and `GET /me` links the documents (its function is
  given the distribution's URL); the app links them from its build's `downloadsUrl`.
- `POST /terms {version}`: with the version current, writes `termsVersion` and `termsAcceptedAt`
  (the server's time) on the account, and an audit item `TERMS#<version>` with the time, the
  installation and the source network. Making the `ACCOUNT` item if it is the first time.
- `GET /me` returns `terms: { current, accepted }`. Every route that does something refuses with
  `403 terms_required` until the current version is accepted, so a new version is asked for at
  the next sign-in, however the account was made: `checkedAccount` (`backend/src/lib/accountCheck.ts`)
  makes a route one, and later routes use it.

App (`src/main/api/`, `src/renderer/`):

- `cognito.ts`: the user pool's API over `fetch` to `https://cognito-idp.<region>.amazonaws.com/`
  (no AWS credentials: these calls are the client's own): `SignUp`, `InitiateAuth` (`USER_SRP_AUTH`, `REFRESH_TOKEN_AUTH`),
  `RespondToAuthChallenge` (`PASSWORD_VERIFIER`, `DEVICE_SRP_AUTH`, `DEVICE_PASSWORD_VERIFIER`,
  `NEW_PASSWORD_REQUIRED`, `SOFTWARE_TOKEN_MFA`), `ConfirmDevice`, `ForgotPassword`,
  `ConfirmForgotPassword`, `RevokeToken`. Not `GlobalSignOut`: signing out revokes this sign-in's
  refresh token alone, and signing out everywhere is an administrator's `AdminUserGlobalSignOut`.
- `srp.ts`: SRP-6a as Cognito does it (the 3072-bit group, `g = 2`, HKDF for the password key,
  Cognito's timestamp format), tested against fixed vectors.
- `AuthService`: the session in the main process. The password is used once, for the sign-up or
  its sign-in's proof, and never kept or logged. The refresh token and the device's key and secret are the only
  secrets kept: encrypted with the OS key (`safeStorage`, as the profiles' files are) in
  `userData/auth.json`, under the user pool they belong to, so a dev and a prod build keep their
  own. The access token is in memory only, refreshed once it has less than 5 minutes left. Sign-out revokes
  the refresh token and keeps the device, so the next sign-in there proves itself as it. A
  refresh Cognito refuses (revoked, expired, its device forgotten) ends the sign-in and says so.
- The terms checkbox at sign-up is accepted with the backend (`POST /terms`) at the account's first
  sign-in, which follows the sign-up at once with the password just typed (the trigger confirmed
  the account). An account that didn't tick it in this app (made by an administrator, or a new
  version) is asked on the card. An account left unconfirmed from before (none was, on dev or
  staging, when codes were dropped) is told to contact support.
- IPC, narrow as now (`src/main/account.ts`): the sign-in state (the email, the step under way, the
  terms), sign up, sign in, a new password, an authenticator code, reset a password (and send its
  code again), accept the terms, sign out, and open a document in the browser. A password or
  code crosses from the renderer once, to be used; no token ever goes to the renderer.
- An **Account** card in the sidebar, in the app's card style, checked in light and dark: signed
  out, **Sign in** and **Create account**; the sign-up form with email, password (the policy
  shown), and the required **I agree to the Terms of Service and Privacy Policy** checkbox with
  links opening in the browser; the steps Cognito asks for (a new password; an authenticator code),
  and **Forgot password?** with its emailed code and **Send a new code**; signed in, the email,
  the backend's status line and **Sign out**, and the terms checkbox again while they are to be
  accepted. Nothing in the app is gated yet. `--snapshot` shoots each state in light and dark.
- Command-line, `--isolated` and spool runs read the same session from the real userData.

What the captain provides for it, before launch: the terms of service and privacy policy,
published at `<downloadsUrl>/legal/` in each environment. No sending domain: nothing is emailed
but Cognito's own password resets.

Cost: Cognito Essentials is free up to 10,000 monthly users; its own email sender is free.

## Security model

The desktop app is untrusted: a customer can read, change or rebuild it. So:

- **The backend decides.** Every protected route checks the Cognito token (API Gateway's
  authorizer) and reads the account from DynamoDB. What the app shows about the account is a
  display of the backend's answer, not a decision.
- **The app holds no secret.** It has the API's URL, the user pool id, the app client id, the
  downloads URL and the catalog key's public key, which are public; the app client has no secret,
  and the app checks for updates with no credentials. No AWS credentials, payment keys
  or signing keys are in the app or the repository.
- **Site code runs only signed.** A customer build carries no site, refuses a checkout's sites
  bundle (`siteBundles.ts`), and runs a catalog only once its manifest's signature checks out
  against the public key it was built with, for its own environment and catalog format, and the
  script downloaded is the one the manifest names (its size and SHA-256); an older catalog than
  the one it has is refused too. The copy it keeps is checked again each time the app starts. Only
  the deployer, the publishing workflow and the release workflow can sign: the key's policy names
  them, no function may use it, and the private key never leaves KMS. The release workflow signs
  the Mac's update with it (Phase 7), but can't put a catalog where `GET /sites` hands it out; a
  signed update's statement and a catalog's manifest can't be taken for each other. A copied or patched app keeps the catalog it had,
  which goes stale as sites change, and no catalog runs on it for longer than a day without the
  backend letting the account have it.
- **Backend secrets are in Secrets Manager**, read at run time by the functions that need each,
  granted that secret alone: `GET /me` and `POST /profiles/claim` read the fingerprint secret; the billing functions and the webhook read Stripe's key (the owner's
  secret, by its name), as `GET /me` does to read a subscription's discount, and the webhook alone reads its signing secret. Stripe's two are kept 5
  minutes a container, so a rolled key or secret is used within that, with no deploy.
- **Payment status is the webhook's alone.** Nothing the app says about a payment is believed: the
  billing routes only open Stripe's pages, and the webhook, every request's signature checked,
  reads each subscription again from Stripe's API before writing it. `GET /me` only fills in the
  discount of an active subscription written before discounts were, read from Stripe (which it
  never changes), on the item as it read it.
- **Least privilege.** Each function has its own role: its own logs, and only the calls it makes on
  the table and the user pool (the resources table above). No function may send email or call
  SES; only the device, tester and checkout routes may ask the user pool: for a user's email and
  status, to forget a device, and (the tester invite alone) to make an account, with a temporary
  password and no email. No function can disable an account, grant an override, set a
  subscription, set a password or change a user's groups, and only `DELETE /account` can delete a
  user, the caller's own, with the password just proved: those are the
  administrator's script's, run with the
  operator's own credentials, and (Phase 8) payment status is the webhook's alone.
- **The owner's role is only the operator's to give.** The owner's account is the user pool's
  `owners` group, read from the access token's `cognito:groups`, which Cognito signs and the
  authorizer checks, never from anything the app sends. Only the admin script (`owner`) puts an
  account in it, with the operator's AWS credentials (prod needs `--yes`), and records it; no
  function's role has a group call, which a test holds. The owner's routes check the role at every
  request, after the account's own checks.
- **Trial and subscription time is the server's**, as above, and so is a trial's count: each
  sign-up takes one of its 30 at the backend (`POST /trial/signups`) before it runs, one a site and
  profile, and the backend refuses the 31st. The app is asked to say each one, as it says each
  run on OneProfile Run: a changed app could leave one unsaid, which holds back ordinary customers,
  as the computer key below does.
- **Devices are an installation id**, a random UUID the app makes once (`userData/installation.json`),
  bound to the Cognito device of the sign-in that registered it. Deleting it makes a new device,
  which counts against the plan's limit until the old one is removed from the account; copying it
  to another computer gives that computer nothing until it signs in there with the account's
  password and registers it, which takes the device and signs the first one out.
- **A trial is once a computer too**, by its machine key (`machineKey.ts`): the OS's machine id,
  keyed on the computer with the app's key and again by the backend with the fingerprint secret,
  which is all that is kept (`TRIALCOMPUTER#`). The id never leaves the computer, and the table
  can't be matched to a computer without the secret. Deleting the app's data doesn't give a second
  trial. A changed app can send a made-up key: like the profile limit, this holds back ordinary
  customers, not a determined one, who still needs another email address, of a domain that takes
email, for each trial (no code proves the address is theirs).
- **A paired phone sees no profile value, and the backend nothing of what the two say.** The
  phone and the computer agree their keys with the pairing code the computer shows, which never
  reaches the backend, and seal every message with them ("The phone companion, as built"): the
  backend relays boxes it can't open, keeps none, and knows only which computer and phone are
  paired and connected. What the computer tells the phone holds no profile value, and every start
  from the phone goes through the desktop's own checks, as a click there would; remote control is
  the computer's to turn off.
- **Data is protected in staging and prod**: retained on stack deletion, deletion protection,
  point-in-time recovery for the table, termination protection for the stack.

### What stays on the computer, and why

The customer's profile (name, date of birth, Social Security number, address, income, driver's
license), the saved site passwords, the Gmail OAuth client and tokens, the site ledger and
results, health checks and run logs all stay on the customer's computer, encrypted with the OS
key as today. The backend never receives them in a form it can read, and the API has no route
that takes them. The one exception is the customer's own choice: with backup turned on ("Backups,
as built"), each profile's values and site ledger are sealed on the computer with a key made from
a passphrase the customer picks and the backend never has, and only those sealed bytes are kept,
in S3. The Gmail connection, the YOLO history, test outcomes, health checks and logs are never in
a backup.

On the computer, in userData, the results are sealed with the profiles' vault (Electron's
`safeStorage`, `src/main/sealed.ts`): each profile's `site-ledger.bin` and `site-ledger-test.bin`
and its `yolo-runs/*.bin` summaries, and `health-check.bin` and `code-quotas.bin`. Versions before
these were sealed kept them as plaintext `.json`; each start seals any it finds
(`src/main/sealing.ts`), first copying them to `backup-before-sealing/`, which goes once none is
left in plaintext, and a start that can't seal one (a full disk) leaves it as it was and reads it
from there until a later start can. A customer's build keeps no page shapes (`page-shapes/`, the
forms each run saw), and the error and update logs (`logs/`) name no site run and no outcome. What
a customer build in dev and staging does tell the backend of its runs is each site's outcome, of no
account and with its reason scrubbed ("Site outcomes, as built"); prod's, once its privacy policy
says so.
For the owner's tools, which can't read the sealed files,
`electron . --export-ledger` (any build, with the account signed in) prints every profile's ledgers
decrypted, as one line of JSON after `LEDGER `.

The app fills forms locally in its own browser, so the backend has no use for them, and keeping
them off it means a breach of the backend exposes only an email address and account metadata,
never anything that could open credit in someone's name. It also keeps the backend out of the
scope of most financial-privacy obligations.

What the backend holds: in Cognito, the email address, a password verifier and any MFA secret;
in DynamoDB, the Cognito user id, trial and subscription state, plan, the payment provider's
customer and subscription ids, each device's installation id, platform, app version, name, Cognito
device id and dates, which installation holds the account's session and since when (and which it
took it over from), the keyed hashes of each computer a trial started on, the app's codes of each site and profile a trial signed up, and of each profile
claimed; in S3, for an account that turned backup on, its backup's sealed bytes, each version's
size and time, and nothing that opens them; in CloudWatch, request metadata including source IP
addresses and user ids, for as long as the retention above.

### Changes that would destroy data: run `cdk diff` first

CloudFormation replaces some resources when certain properties change, and a replacement of the
user pool or table is a new, empty one. Before every staging or prod deploy, read `npm run diff`
for `replace` (docs/deployment.md). In particular, never change after launch:

- the user pool's sign-in alias (email), its required attributes, or a custom attribute's
  definition: Cognito replaces the user pool, and users' passwords can't be exported, so every
  customer would have to reset theirs;
- the table's name, keys or key types: the replacement fails, as the table is named, and the
  data stays;
- the table's or user pool's logical id (renaming the construct in `infra/lib/backendStack.ts`);
- the catalog key (`CatalogKey`): a new key has a new public key, and every app built for the
  environment refuses every catalog it signs until it is updated;
- the backup bucket (`BackupBucket`): a new one is empty, every customer's backup in the old.

Retention and deletion protection mean an accident leaves the old resource in place rather than
deleting it, but the app would then talk to the new, empty one.

## Cost

Approximate list prices in us-east-1, for about 100 customers each using the app daily (about
300,000 API requests a month in prod):

| Service | Monthly |
| --- | --- |
| API Gateway HTTP API ($1.00 a million requests) | about $0.30 |
| Lambda (free tier: 1 million requests, 400,000 GB-seconds) | $0 |
| DynamoDB on demand, storage and point-in-time recovery (kilobytes of data) | under $0.10 |
| Cognito Essentials (free up to 10,000 monthly users) | $0 |
| Secrets Manager ($0.40 a secret, three an environment with Stripe's key; each read once a Lambda container, Stripe's every 5 minutes at most, at $0.05 a 10,000 reads) | $3.60 |
| CloudWatch Logs (a few MB) and 3 alarms, one an environment ($0.10 each, 10 free) | under $0.30 |
| SNS email | $0 |
| CDK bootstrap bucket (asset zips) | under $0.05 |
| S3 for installers (about 0.9 GB a release, every version kept; 20 releases about $0.40) and CloudFront (each customer's updates, a few hundred MB a month, and an update check every 4 hours: inside the free 1 TB and 10 million requests a month) | under $0.50 |
| KMS keys signing the site catalog ($1 a key, one an environment; a signature a publish, at $0.03 a 10,000) | $3.00 |
| The site catalog: `GET /sites` (at the start and every 30 minutes the app runs: about 50,000 requests a month), S3 for the catalogs (0.9 MB a version, kept: well under a GB a year) and their downloads (each customer downloads a new version once, about 8 GB a month at a few versions a day: inside AWS's free 100 GB of data out, about $0.70 past it) | under $0.20 |
| The backups ("Backups, as built"): `GET /backup` every 5 minutes the app runs with backup on, a few uploads a day, and S3 storage of a few hundred kilobytes a version kept 30 days | under $0.30 |
| The session lease (step 9): a renewal every 2 minutes, 8 hours a day, about 720,000 requests a month, measured on dev: API Gateway $0.72, DynamoDB $0.54 (a put, and a consistent query of the account's partition, about 1 read unit), CloudWatch Logs $0.40 (about 1.1 KB a renewal: the function's lines with Lambda's own, 0.8 KB, and the access log's, 0.3 KB), Lambda inside its free tier (about 150 ms a renewal) | about $1.70 |
| The phone companion: a relay connection a computer while the app is open and a phone while its app is (WebSocket API, $1 a million messages and $0.25 a million connection minutes: a computer open 8 hours a day is about 15,000 minutes a month), its state sent as runs change (a few thousand messages a day while a run goes, a few hundred bytes each), and the functions' requests and logs | under $0.50 |
| **All three environments** | **about $10.60** |

The session's renewals are about $1.30 a month in requests and $0.40 in logs; an app left open
around the clock triples them. The interval is the server's (`renewEverySeconds`, with the lease's
5 minutes, `LEASE_SECONDS`), so it can be lengthened without an app release.

Later phases add CloudFront in front of the API (within CloudFront's free tier): about $10 a
month in all, $12
with Cognito's Plus plan, inside the $5 to $20 target. The profile fingerprints (Phase 6) use the fingerprint secret already there. The only costs that grow with abuse are API requests and Lambda, which the API's
throttle bounds (prod's 20 requests a second, all month, would cost about $60, a level the
logs would show long before).

## Licensing and sharing

The captain's decisions: licensing is by account alone, no license keys, and sharing an account is
held back by the backend, never by the app alone. Each measure, how it is built, and its cost:

| Measure | How | Cost |
| --- | --- | --- |
| 1. **A device limit a plan** (Run 1, Pro 2, Business none), an entitlement an account can have changed | The `DEVICE#` items and the `activeDevices` counter, in one transaction with the limit as its condition (access pattern 3); the limit from the plan's entitlements or the account's override. Each device is bound to the Cognito device of the sign-in that registered it, so an installation id copied to another computer is that computer's own sign-in, which must register it again (with the account's password) and then replaces the first: one of the plan's devices is one computer | none beyond requests |
| 2. **Few device swaps** (say 2 removals in 30 days) | The account's `recentSwaps`, checked and appended in the removal's transaction (access pattern 4); support can grant more with an override | none |
| 3. **One session at a time** (but on OneProfile Business, whose computers each hold their own at once) | A lease (`LEASE`) the app takes at start and renews every 2 minutes while it runs, for 5 minutes at a time (access pattern 8), and gives up as it quits; held by another installation, the app shows "in use on another computer", which may take it over at once (being signed in on one of the account's devices is what allows it), the lease recording whom it was taken from and when; the one it was taken from is told at its next request and its runs end after their step. A closed or crashed app's lease runs out by itself. Every protected call checks it (`checkedAccount`), but the device and lease routes and `GET /me`. The lease is the installation's: the app, a spool runner and command-line runs share it | about $1.70 a month at 100 customers (a renewal every 2 minutes, 8 hours a day, logs included; Cost, below) |
| 4. **A new device needs the account's password** | The captain's decision (2026-10-14): no code is emailed for a new device, nor to take the session over. Signing in on the computer is the proof; the plan's devices (1), its swaps (2) and the one session at a time (3) still bound how far one account goes. A new installation's device is `ACTIVE` at its first registration, within the plan's limit. Until then, a code was emailed for each (SES, its HMAC kept, 10 minutes, 5 tries, rate-limited), which needed a sending identity, SES's production access and a domain before launch | none |
| 5. **Removing a device revokes its sign-in at once** | The device becomes `REMOVED`, and every protected call and lease renewal checks the device, so it is refused at its next request. Cognito's `AdminForgetDevice` also forgets the device its refresh token is bound to (device tracking, Phase 3), which stops it refreshing (confirmed on dev). For a compromised account, `AdminUserGlobalSignOut` ends every sign-in | none |
| 6. **Unusual use** | Each lease taken and device registered writes a `SIGNAL#` (the installation, a hash of the source network, the country); rules over the last day (distinct devices, networks, countries) set `reviewRequired` (the next device is checked again, how to be decided with the checks) or `DISABLED` for review, with an alarm to the captain. The country comes from CloudFront's viewer headers, so CloudFront goes in front of the API (also the way to AWS WAF if ever needed). Cognito's threat protection (the Plus plan's adaptive authentication: risky sign-ins asked for more, or blocked) adds sign-in risk on top | CloudFront within its free tier; Plus is $0.02 a monthly user with no free tier, about $2 a month at 100 (optional) |
| 7. **A profile limit** (a tester's 2 people; every plan, and the trial, any number, Run's each profile's runs charged) | The app derives a fingerprint of the profile's identity (normalized name, date of birth and SSN) with scrypt and a random salt of the account's, so the same person in two accounts can't be linked, and sends only that; the backend keys it again with a secret of its own (HMAC with the fingerprint secret, made in Phase 4) before storing it as `PROFILE#<key>`, so even the table and the salt together don't let anyone recover or test an identity. Counted against the plan as devices are (access pattern 9). **Enforced by the backend at every run**: `POST /runs` and `POST /trial/signups` carry the fingerprint of the person the profile is, and are refused (`409 profile_not_claimed`, on any plan) for a person the account didn't claim, so a profile edited into another person runs only once that person is claimed: within the plan's people, or by an explicit swap (**Replace this person**: a person claimed before given up for it, 2 in 30 days, `recentPersonSwaps`, like device removals). One of the name, the date of birth and the SSN corrected while the other two stay the same (the claim's `anchor` and `anchors`) is the same person, 2 corrections in 30 days. **Each save of a profile's details claims its person too** (docs/profile-limits.md), as a draft until it runs, so another person past the account's people isn't saved, and a removed profile's drafts (people saved, never run) are given back (`POST /profiles/release`). The limit is the account's own where the owner set one (`ENTITLEMENTS`, from the Admin panels). A run's cover, and a trial's sign-ups, are the person's (the claim's `person` id), so editing between runs never avoids a charge or reuses a sign-up. A changed app can send a made-up fingerprint (or one person's for another): this holds back sharing by ordinary customers, not a determined one. The date of birth and SSN are optional: a profile without them, or one of them, is claimed by a fingerprint of its name and address with what it has, marked partial with its `parts`, and as it gets them that claim is moved to the fuller key (`replaces`), so the person is still counted once: only a partial claim the same profile made, by one with strictly more of the date of birth and SSN, so at most twice, never a whole claim, another profile's or another account's | none beyond the secret already there |

OneProfile Run is charged by the run, and runs are counted the same way: by the backend, never by
the app's word. The app says each run as it starts (`POST /runs`: its id, a YOLO start or a site
alone, and codes of the profile and site) and starts it only once answered; the backend alone
decides whether it is a new run, charged on the saved card before the answer, or part of a charged
one of the last 24 hours ("OneProfile Run, charged as each run starts", below). A changed app could
say nothing, as with the measures above: this charges ordinary customers rightly, and can't stop a
determined one from running uncharged.

The app's state for all of it comes from `GET /me`, which grows from the first `{ userId }`
without changing what it already returns; its full shape, and every route above, are in
[api-contract.md](api-contract.md). The app reads only the fields it knows (`SubscriptionService`
reads `account` today) and ignores the rest, so each phase adds fields without breaking older apps.

## The plan from here

The captain's order: signing in next, payments last, with Stripe.

### Phase 3: signing in, and the terms

As "Phase 3, as built" above: sign-up and sign-in in the app, the terms accepted at sign-up and
asked for again on a new version.

### Phase 4: accounts, trials and plans

- The DynamoDB access layer (`backend/src/`), the plan catalog and entitlements, the
  account-state rules above.
- The trial starts at the first sign-in, on the server's clock; one per account.
- `GET /me` returns the account's state and entitlements; `SubscriptionService` shows them.
- An administrator's script to disable an account and to grant an entitlement.

### Phase 4, as built

Built as planned, with the differences called out. Backend (`backend/`):

- **The access layer** (`src/lib/accounts.ts`): an account's record from one consistent `Query`
  on its partition and a plan's `PLAN#` item by `GetItem` (access pattern 1), the trial's
  transaction (2) and the terms' (11).
- **Plans** (`src/lib/plans.ts`): Starter (1 computer, 1 person) and Pro (2, 2), 2 swaps in 30
  days and a 24-hour trial each (since replaced by Pro and Run: "OneProfile Pro and Run, as
  built", below). These are the code's defaults: the `PLAN#<plan>` items are seeded from them the first time a plan is asked for, and from then on the items count,
  so a limit changes without a deploy (`npm run admin -- plan`, deployment.md). A field missing
  from an item, or one that isn't a whole number of 0 or more, falls back to the default; an
  account's `ENTITLEMENTS` item overrides any of them. Prices are Stripe's (Phase 8).
- **The state** (`src/lib/accountState.ts`), as "Account states" above: pure, from the items and
  the server's time at each request. The past-due grace is 3 days from the first failed payment.
- **The trial** (since 30 sign-ups in place of 24 hours: "The free trial, as built", below) starts at the account's first `GET /me` with the current terms accepted (the plan
  said "the first sign-in": the terms come first, as nothing may be used before them), with no
  trial or subscription yet and not disabled: 24 hours of Pro (`PLAN#pro`'s `trialHours`, or the
  account's override), once an account and **once a computer**. The computer is known by the app's
  `X-Machine-Key` (`src/main/api/machineKey.ts`), which the backend keys again with the fingerprint
  secret (`src/lib/computers.ts`) for the `TRIALCOMPUTER#` claim. Without a machine key, or from a
  computer that had a trial, none starts and nothing is written, so the same account signed in
  from a computer that never had one gets its own. The captain took this recommendation: an
  installation id alone would give a new trial to anyone deleting the app's data.
- **`GET /me`** answers, besides `userId` and `terms`, `account` (`state`, `plan`, `access` with
  its `reason`, `trial`, `subscription`) and `entitlements` (api-contract.md).
- **The account checks** (`src/lib/accountCheck.ts`): after `403 terms_required`, every later
  route refuses `403 account_disabled` and `403 account_expired` (with the reason), the same
  decision as `GET /me`'s `access`.
- **The administrator's script** (`npm run admin` in `backend/`, `scripts/admin.ts`): shows an
  account; disables and enables it; grants and clears entitlement overrides; changes a plan's
  limits; and, for tests in dev and staging only, sets or removes a subscription. It runs with the
  operator's own AWS credentials, finds the account in the user pool by email or id, and writes who
  ran it with each change; a change in prod needs `--yes`. No function or route can do any of it.

Infrastructure: the fingerprint secret (`FingerprintSecret`, in `data.ts`, retained in staging and
prod), and `GET /me`'s role given `Query`, `PutItem` and that secret's read.

App: `SubscriptionService` reads the new fields, and the Account card shows the plan and its state
in one line under the account's email ("Pro trial - 23 h left", "Starter - active", "Pro - payment
past due", "Pro - cancelled, ends Nov 13", "Expired", "Disabled"), asked of the backend when the
card shows a signed-in account and again once its terms are accepted. Nothing is gated: the status
screens came with step 6 ("The account's status screens", below). Command-line, `--isolated` and
spool runs don't call the backend, and are unchanged.

### Phase 5: devices and the session

- `POST /devices/register` registers the installation within the plan's limit; `GET /devices` lists them; `DELETE /devices/{installationId}` removes one
  within the month's swaps and revokes its sign-in (measures 1, 2, 4 and 5). In `devices.ts`.
- `POST` and `DELETE /sessions/lease`: the session lease and "in use on another computer"
  (measure 3), built with step 9 (below).
- The app registers at sign-in, shows its devices, and lets the customer remove one.
- Command-line, `--isolated` and spool runs share the app's installation id and session.

### Phase 5, as built (step 4 of the captain's list)

The devices, the swap cap and the profile limit; the session lease is step 9 (below). Built as
planned, with the differences called out. The emailed code a new device first needed was dropped
on 2026-10-14 (the captain: "we dont need to send emails"), as the bullets say.

Backend (`backend/`):

- **The device check** (`src/lib/devices.ts`, `checkedAccount` in `src/lib/accountCheck.ts`):
  every route that does something now refuses, first, a sign-in whose device was removed (`403
  device_removed`), then the account checks, then, unless it is a device route, an installation
  that isn't an `ACTIVE` device of the account for this sign-in (`403 device_unregistered`). An
  installation is bound to the Cognito device of the sign-in that registered it (the access token's `device_key`, which Cognito sets and the authorizer checks, so the
  app can't choose it): the decision the plan's limit needed, as an installation id is only a file
  that can be copied. Confirmed on dev that the first access token of a new device's sign-in carries
  its `device_key`.
- **Registering** (`POST /devices/register`): a new installation (or a removed one signed in anew)
  is `ACTIVE` at once, taking one of the plan's devices in the transaction of access pattern 3: the
  password that signed in is the proof. A device of the account that another sign-in holds (the
  same installation signed in anew, or its id copied to another computer), or a `PENDING` one left
  from when a code was emailed, is taken by this sign-in, using none of the plan's others, and
  Cognito forgets the Cognito device it was bound to. Until 2026-10-14 a new device was `PENDING`
  until a 6-digit code emailed to the account (SES) was entered. Since 2026-10-21 each device keeps
  its computer (the machine key, keyed as the trial's computer is), and a new installation on a
  computer already registered (the app installed again, or its data deleted) replaces that
  computer's device rather than taking another of the plan's (a customer's reinstall had shown as
  a second computer of the same name); duplicates from before are tidied at the account's next
  registration.
- **Removing** (`DELETE /devices/{installationId}`): access pattern 4 on the account's `version`.
  An active device's removal is one of the plan's `swapsPer30Days` (the captain's 2 in 30 days);
  a `PENDING` one's (left from before) isn't, as it never was in use. Then `AdminForgetDevice` on its Cognito device; a
  failure there is logged, the device check covering it.
- **Removing a device signs it out.** Its next request on any route answers `403 device_removed`,
  `GET /me` says its device is `REMOVED`, and its refresh token is refused once Cognito forgot its
  device (confirmed again on dev, below). Within the access token's hour, only the backend's check
  stands between it and the API, which is why every route makes it.
- **Profile claims** (`POST /profiles/claim`, in `sites.ts` as planned): access pattern 9, the
  fingerprint keyed again with the fingerprint secret, which fits its purpose (it keys what the app
  fingerprints) and is already retained in staging and prod. `GET /me` makes the account's
  `profileSalt` (16 random bytes) the first time it is asked once the terms are accepted.
- The administrator's `show` lists the account's devices and its profile claims.

App (`src/main/api/`, `src/renderer/account.ts`):

- `DeviceService` registers this installation when the Account card shows a signed-in account
  with its terms accepted (after each sign-in, and at each start), with its platform, the app's
  version and the computer's name (macOS's Computer Name, or the host name), and lists the account's
  computers; a computer added says so for a while ("This computer is added to your account"). The
  card opens for what this computer needs: with the plan's computers all in use, the list to remove
  one from. Signed in and in use, it folds to "This computer · 1 of 2 computers" with **Manage**,
  which lists them with **Remove**: it asks first, saying the computer is signed out at once, comes
  back only by signing in again, and how many of the plan's 2 removals in 30 days are left.
- An answer saying this computer was removed (`403 device_removed` from any route, or `GET /me`'s
  device `REMOVED`) signs it out here, with "This computer was removed from your OneProfile account,
  so it's signed out here" (`Backend`'s observer of every answer, `AuthService.removedHere`).
- `ProfileService` derives a profile's fingerprint (scrypt, N 2^15, of its normalized first and last
  name, date of birth and SSN, with the account's salt) and claims it as a run from the sidebar
  starts; the card shows whether the profile is on the plan ("Sam Sample: 1 of 2
  people on your plan"). Since "Editing a profile into another person" (below), every run waits on
  the claim, and the backend refuses a run of a person not claimed.
- Command-line, `--isolated` and spool runs call none of it: they share the app's installation id
  and sign-in as before and run unchanged.

Cost: four more functions within Lambda's free tier.

### The account's status screens (step 6 of the captain's list)

The Account card says what the backend answered, and nothing else: `GET /me`'s `account` and the
refusals of other requests. The backend refuses a request whatever the card shows. The app opens
only while the backend's last answer lets the account in (the sign-in screen's plan step otherwise,
"The sign-in screen and whose profiles" below); once open, runs are gated by the session (step 9),
and a customer build has sites only while the backend hands it the catalog ("Phase 6, as built").
What it says (`planStatus` in `src/shared/plan.ts`, rendered by `src/renderer/account.ts`), each
screenshot in the Light and Dark themes by `--snapshot` (`account-status-*`, `account-device-*`):

| Answer | The card |
| --- | --- |
| `TRIAL` | A panel: "Free trial: 27 of 30 sign-ups left" (`signupsLeft` of `signups`, never a countdown), what it covers (sign-ups and simple sign-ups, any number of profiles; prequalifications, hard pull applications and quotes need a plan), and either plan's button; in the warning colour from 3 left, and with none left, its last sign-ups finishing |
| `ACTIVE` | A line: "Pro plan · renews Nov 13" (`currentPeriodEnd`) |
| `PAST_DUE`, `past_due_grace` | "Payment didn't go through": what happened, the grace counted down to `graceEndsAt`, and Fix payment |
| `PAST_DUE`, `payment_past_due` | "Pro is paused", and Fix payment |
| `CANCELLED` | "Subscription cancelled": on until `currentPeriodEnd`, no more charges, and Resubscribe |
| `EXPIRED` | Why, by `reason` (the trial's 30 sign-ups used, the subscription ended and when, this computer had its trial, this computer couldn't be identified, no plan yet), the plans' prices (the terms', `PLAN_PRICES`), and Subscribe |
| `DISABLED` | "This account is turned off", and where to ask (the terms' contact) |
| `OWNER`, `TESTER` | A line: "Owner · unrestricted, never billed", "Pro tester · through Nov 30" (its grant's last day) |
| `device_limit_reached` | "Computer limit reached": the plan and its computers, the list to remove one from with the removals left in 30 days, and on Run, Switch to Pro |
| `review_required` | Planned with the unusual-use checks; until then the computer is "not now", as for an account's other refusals |
| `terms_required`, `device_removed` | The terms' form, and the signed-out notice, as before |

The card's pill says the state too ("Trial", "Payment issue", "Paused", "Cancelled", "Expired",
"Turned off"). The plan is asked of the backend at each start and sign-in, after a refused request
(`Backend` sees every answer: `403 terms_required`, `account_disabled` or `account_expired` asks
`GET /me` again and pushes it to the card, the terms are asked for again on the first; `403
review_required` or `device_unregistered` from a route other than the device
routes registers this computer again, whose answer the card shows), after each of the trial's
sign-ups (its count), when the grace or a cancelled period runs out, when the window comes back after 5 minutes, and every 15 minutes
(at 100 users, about 300,000 `GET /me` a month: well within Lambda's free tier and under $1 of API
Gateway and DynamoDB). Offline, the card keeps what the backend said last.

Every Subscribe, Upgrade, Resubscribe, Fix payment and Manage button goes to `UpgradeService` in
the main process, which opens Stripe's pages (step 8, "Phase 8, as built" below). The owner's
account and a running tester's are a line ("Owner · unrestricted, never billed", "Pro tester ·
through Nov 30") with no billing button, and a tester's ended grant a panel, "Your tester access has
ended", with either plan's button ("The owner and testers, as built", below).

### The sign-in screen and whose profiles

The captain's ask (2026-10-14): signed out, the app showed the saved profile (name, address, SSN
ending), the sites and the Overview, as the profiles are encrypted with the computer's own key and
open without the account. Now:

- **The window opens to a sign-in screen** (`src/renderer/gate.ts`): OneProfile's mark, name and
  line, Sign in (Forgot password under it), Create account (the password's rules and the terms
  checkbox with its documents), and Cognito's steps, each problem in words. Signed in, what the
  account needs first: the backend asked ("Checking your account…"), the terms to accept, or the
  plan step, its status and the buttons to Stripe's pages, with Check again, where the account may
  not use the app now; an account made here sees its trial first ("Free trial: 30 of 30 sign-ups
  left"), with the plans, and **Start using OneProfile**. A trial whose sign-ups are all used shows
  the plan step as soon as no site runs (`AccessGate`'s `busy`), the backend letting the account in
  an hour more only so its last sign-ups finish. Then the app. Signing out shows the screen again. Each screen is shot in
  Light and Dark by `--snapshot` (`gate-*`).
- **Enforced in the main process** (`AccessGate`, `src/main/main.ts` `followGate`): until it is
  open, every IPC call for a profile, the sites, runs, YOLO runs, the ledger, the health check,
  Activity, the background runner or Gmail is refused ("Sign in to your OneProfile account
  first."), and nothing of them is pushed to the window. It opens on `GET /me`'s
  `access.allowed`, whoever asked it; an answer that lets the account in is kept, encrypted, in
  `userData/access-check.bin` with when it came, and lets it in for a day without asking again (the
  catalog's offline day); a process's own answer counts for its day too, whatever another process
  kept in the file since. Past it, the backend is asked; unreachable, the screen says so, with Try
  again. "Checking your account…" shows only while the backend is being asked: a gate shut on no
  answer asks at once, and an ask that ends with no answer for the account says so, with Try again,
  as the plan step does where `GET /me` answered nothing. An answer that doesn't let it in (the trial or plan over, a payment late, turned off,
  terms to accept) shuts the app at once. Shut, runs stop, the panel is made again empty, the
  account's profile, ledger and Gmail tokens are forgotten, and the window's page loads again, so
  it holds none of it. The encrypted files stay on disk.
- **Each profile is its account's** (`src/main/profiles.ts`): `profiles.bin` names the account
  (Cognito user id) each profile belongs to on this computer, and each account's active one. An
  account sees only its own; one with none here gets an empty "Profile 1". Profiles of no account
  (made before this, or listed again from their folders) are claimed by the first account to sign
  in here.
- **Each environment's app has its own data folder** (`src/main/dataFolder.ts`): prod's
  `OneProfile` (as Electron would name it), staging's `OneProfile Staging`, dev's `OneProfile Dev`,
  in the OS's application data folder. Every build once shared `prequal-checker`, so a dev build's
  spool runner and the prod app on one Mac each kept their own account's answer in the other's
  `access-check.bin`, and the prod app sat on "Checking your account…". An environment's first
  start copies that folder into its own where the data is its: always for dev, and for staging or
  prod only where `auth.json` was signed in to that environment alone (a customer's), never a
  running process's presence files or Chromium's caches; the shared folder is left as it was. The
  Keychain key keeps the old name (`identity.ts`), so the copy opens.
- **Command-line runs and spool runners** use the installation's sign-in and the backend's last
  answer, as they use its session lease: `--test-run`, `--isolated`, `--test-mode`, `--yolo`,
  `--yolo-spool` and the rest open the signed-in account's profiles, asking `GET /me` only past
  the day. With no account signed in, or one the backend doesn't let in, they read no profile and
  end, saying why; a spool runner refuses each job so. `--snapshot` keeps its own made-up account.
- It is a display of the backend's decision, like the card: every request is still the backend's
  to allow.

### The owner and testers, as built

The captain's added step: an owner's account with unrestricted access, and test accounts for the
owner's dev testers. Built as agreed, with the decisions called out.

- **The owner's account** is the user pool's `owners` group (`infra/lib/auth.ts`). The backend reads
  it from the access token's `cognito:groups` claim (`backend/src/lib/roles.ts`; API Gateway hands a
  list claim to the function as one string, `[owners]`), which only Cognito can put there, so no
  route or app path can grant it. Confirmed on dev: Cognito puts `cognito:groups` on access tokens,
  as `["owners"]`. Only the admin script's `owner` command puts an account in the group, with the
  operator's own AWS credentials, and records it. A change to the group reaches a sign-in at its
  next token, so within the hour.
- **Its access** is a state of its own, `OWNER` (`accountState.ts`), over the trial and the
  subscription; `DISABLED` still wins over it. No trial starts for it; it has no plan, and no limit
  on computers, removals or people (`NO_LIMITS` in `plans.ts`: each limit null, and every check
  skips a limit that is null; its computers and people are still counted). It still needs a
  registered device for every route that does something, and the session
  lease's one session at a time (step 9) applies to it as to anyone.
- **Never billed**: `neverBilled(status)` in `accountState.ts`, true for the owner's account and a
  running tester's, is the one check Phase 8's checkout refuses them by (`403 billing_exempt`). The
  webhook writes a tester's subscription (one it had as a customer) as Stripe says, as the `TESTER`
  state wins over it while the grant runs, so no payment counts against it.
- **Testers** (`/admin/testers`, `infra/lib/admin.ts`): the owner enters an email in the Testers
  panel of the app's Admin view, which the app offers only when `GET /me` says the account is the owner's. The backend
  makes the account with Cognito's `AdminCreateUser`, its email verified, with a temporary password
  of its own making (`backend/src/lib/temporaryPassword.ts`: 20 characters from the OS's random
  source, each kind the policy asks for) and no email (`MessageAction: SUPPRESS`). The answer
  carries the password once, and the panel shows it once with **Copy**, for the owner to hand on,
  until **Done** or the owner's next step: it is never logged, written to the table or the audit,
  or kept by the app. The app's sign-in asks for a new password at the first sign-in, within the
  user pool's 3 days. An account already there is made a tester as it is, an invited one never
  signed in too: no function may set a password, so a new temporary one for it is the operator's
  (the admin script's `temporary-password`). The `TESTER` item, in the tester's own partition and
  so read at every request, gives a tester's own entitlements (`TESTER_ENTITLEMENTS`: Pro's 2 computers and 2 swaps, and 2 people, the one limit on people left) until its `endsAt` (none: until cancelled) or
  its cancelling, after which the account is `EXPIRED` (`tester_ended`) at its next request. No
  trial starts for a tester, then or after. Testers accept the terms like anyone.
- **Every change is checked and recorded.** The owner's routes refuse any other account
  (`403 owner_required`) after the account and device checks. Each grant and cancel is written in
  one transaction with an `AUDIT` item (who, what, when), as is each `owner` change of the admin
  script. The list reads GSI1 (access pattern 12), which can lag a write by a moment, so the app
  keeps the row an action answered over the listed one.
- **Emails stay in Cognito**: the table keeps testers by user id, and the list asks the user pool
  for each one's email (`AdminGetUser`, one a tester, at the owner's scale).
- **The group survives deploys**: the `owners` group is retained, with its logical id fixed at its
  first deploy's, since a group deleted is its members gone. Dev's of 2026-10-14 from a branch that
  predated the group deleted it, and the owner's account with it, until the admin script put it
  back (deployment.md, section 14).

Cost: three functions within Lambda's free tier and a few table items; nothing bills by the hour.

### OneProfile Business, as built

The captain's ask: a plan with unlimited computers and profiles, several computers in use at once,
that only the owner can invite accounts to, as testers are; paid, at a monthly price the owner sets
for each account as they invite it (one Stripe price an invitation).

- **The plan** is `business` (`backend/src/lib/plans.ts`): no limit on computers, people or
  removals (each null, as the owner's), changeable per plan or account as any plan's
  (`PLAN#business`, the admin script's `plan` and `grant`). Nothing else differs: the terms, an
  active device and the account checks apply as to anyone.
- **Several at once.** While a Business account may use the app, each of its active devices holds a
  session of its own (`severalSessions` in `backend/src/lib/session.ts`): `checkedAccount` asks no
  lease of it, `POST /sessions/lease` answers each its own (never written, so none is ever in use
  elsewhere), and `GET /me` says `HELD` on each. The app needs no change: its renewals always
  succeed. Every other account keeps the one lease, and a Business account whose access ends is
  back to it (it may use nothing then anyway).
- **Invited by the owner alone** (`/admin/business`, `infra/lib/business.ts`): the Admin view's
  Business panel, beside Testers, takes an email, a monthly price in US dollars ($1 or more) and an
  optional note. The backend makes the account as a tester's invite does (Cognito, no email, a
  temporary password shown once with **Copy**), makes it a Stripe price of its own on the Business
  product (`oneprofile-business`, monthly, lookup key `oneprofile-business-<userId>`, metadata
  naming the account), and writes the `BUSINESS` item with its `AUDIT` record. An account with Pro
  on (paid ahead) can't be invited until it ends; one on Run can, as Business's checkout takes Run's
  place once paid, as Pro's does; a running tester's is refused until its grant is ended.
- **Only the invited reach it, checked twice.** `POST /billing/checkout` with `business` needs an
  open invitation (`403 business_not_invited`) and uses its price, never one the app names; an
  invited account's Pro and Run checkouts are refused (`409 business_invited`), and it starts no
  trial. The webhook writes a Business subscription only for the account its price was made for
  (the price's metadata) with an invitation: anything else is logged as an error and written
  nowhere. And the state gives a Business subscription access only while its invitation runs.
- **What the invited account sees**: `GET /me` says `EXPIRED`, `business_invited`, with the price
  (`account.business`), and the app's plan screen and Account card offer one button, "OneProfile
  Business · $499.00/mo · unlimited computers and profiles", Stripe Checkout of its price. Once paid,
  past-due grace, cancelling in the portal at the period's end and renewing work as Pro's
  (`subscriptionItemFor`, unchanged); a subscription that ended leaves the invitation open, so the
  account may subscribe again.
- **The owner's actions**: the list shows each account's price, note and state (invited, active,
  past due, cancelled). **Change price** applies from the next billing period: a new price of the
  account's own, the subscription moved to it with nothing prorated, the old one archived. **End
  access**, asked under its row, at the period's end (the subscription set to end then; a renewal in
  the portal is set to end again by the webhook) or now (cancelled at once, nothing prorated or
  refunded: a refund the terms owe is the owner's to give in Stripe's Dashboard). Either way the
  price is archived, and once access is over the account may take Pro or Run like anyone, with no
  trial.

Cost: four functions within Lambda's free tier, a few table items, and a Stripe price an
invitation; nothing bills by the hour. A Business computer's renewals cost what a lease's do.

### The Admin dashboard, as built

The captain's ask (firstmate's brief, `data/pq-admin-dashboard`): the owner's customers, plans,
monthly revenue and runs, as more panels in the Admin view beside Testers and Business.

- **Overview** (`GET /admin/overview`, `infra/lib/dashboard.ts`): what the Pro and Business
  subscriptions paid now bill a month, each at the amount Stripe bills it (one listing of Stripe's
  active subscriptions; Stripe unreachable, the backend's own prices, and the panel says so),
  OneProfile Run's charges this month from the backend's run records (those that stand: paid or
  begun), the accounts and the new ones a day for 30 days (the user pool's sign-up times), and how
  many are on each plan and in each state.
- **Runs** (`GET /admin/runs`): what the backend already records, a day at a time for 30 days:
  OneProfile Run's runs started (their free retries apart) and charged, and the trial's sign-ups.
  Pro's, Business's and testers' runs are recorded nowhere. How each site went in customers' runs
  is the **Site problems** panel's ("Site outcomes, as built"), with nothing of the account.
- **Customers** (`GET /admin/customers`): every account in the user pool, newest first, its email
  and sign-up time from the user pool, its state and plan worked out as its own requests have them
  (`accountStatus`, with `NEW` for one that never accepted the terms and `INVITED` for a Business
  invitation not paid), its active computers and when one was last seen; searched by email, shown
  by plan. Its row's **Make tester** and **Invite to Business** open those panels with the email
  filled in: no new route changes an account.
- **Read only, the owner's alone.** Each route is an owner route (`ownerRoute`: the token's group,
  an active device and the session). Their functions alone may scan the table and list the user
  pool (`ListUsers`, and `ListUsersInGroup` of the owners, which the owner's state needs); none
  writes anything, and the overview's alone reads Stripe's key. No profile data is read: it never
  reaches the backend, and the scan reads no `PROFILE#` claim.
- Both read the whole table (access pattern 18), so they take 25 seconds and 512 MB at most, and
  the app asks for them only as their panel opens.

Cost: three functions within Lambda's free tier, a scan at each opening of a panel (cents a month),
and a free Stripe listing.

### Site requests, as built

The captain's ask (the same brief): customers suggest sites from the app, and the owner sees them
in Admin to prioritize.

- **Suggest a site** (`POST /site-requests`, `infra/lib/siteRequests.ts`): any account that may use
  the app, from the Sites card's link or a search that found nothing, sends a site's name, its
  address and an optional note. The backend keeps them with the account and the time (access
  pattern 17), counted under the address's domain once an account, and holds each account to 5 a
  day; the route is throttled to 2 a second (burst 5) across accounts.
- **Site requests panel** (`GET /admin/site-requests`, `POST /admin/site-requests/{domain}`): the
  domains most asked for first, each with how many accounts asked and when, its requests (each
  account's email from the user pool, the address and note) under it on Show, and its status the
  owner sets: new, planned, added or declined. The accounts aren't told; the address is shown as
  text, never opened from the app.

Cost: three functions within Lambda's free tier, and a few items a request.

### Problem reports, as built

The captain's ask (firstmate's brief, `data/pq-report-problem`): a **Report a problem** button that
sends the app's logs and version in one click, so a support case takes a minute instead of a
debugging round. No email is sent of it.

- **From every screen** (`src/renderer/report.ts`): the sidebar's header, and a link on the sign-in
  and account screens, the in-use screen and the Update required screen, open one dialog over
  everything. The user writes an optional note and sees exactly what goes before it does: the app's
  version, environment and build, the platform and its version, the account it goes with (or that
  it goes without one), and the last part of each log (userData's `logs/`: `errors.log`,
  `updates.log`, `notice.log`; and on Windows the installer's `%LOCALAPPDATA%\OneProfile\install.log`,
  UTF-16), each to read in full. The main process makes the report and keeps it; the page sends
  only the note and the id of the report it showed (`src/main/reportIpc.ts`).
- **Scrubbed on the computer** (`src/main/report.ts`, tested against the logs' real lines in
  `test/report.test.ts`): every value saved in any profile on the computer (and its Gmail
  connection's), the account's email and the user's home folder go first, then anything shaped like
  an email address, a token, key or credential (`token=…`, `Bearer …`, a JWT, AWS and Stripe keys,
  long base64 or hex), a link's query, fragment and id-like path parts, an SSN, card, phone or
  date, an IP address, and any other run of 4 or more digits (a code, a ZIP) but a log's own times,
  versions, line numbers and UUIDs. The note is scrubbed the same, and the dialog shows it as sent.
  Each log is its last 48 KB, from a whole line, the report cut to fit under 256 KB.
- **Sent** (`POST /reports`, `infra/lib/reports.ts`): signed in, with the access token, and with
  no account checks at all, so an expired account, one that hasn't accepted the terms or one whose
  session another computer has can still report; signed out, or where the sign-in's token isn't
  taken any more, to the open `POST /reports/signed-out` through a client that sends no token,
  with the installation's id. Neither is refused for the app's version (the Update required
  screen's report). Each UTC day: 5 an account and 5 an installation, and signed out also 10 a
  network (its /24's hash) and 100 from everyone signed out, counted in one transaction with the
  report's index item (access pattern 22); the routes are throttled to 2 a second (burst 5) and 1
  a second (burst 3). The report is put whole in a private, encrypted bucket of its own
  (`ReportsBucket`), its index item in the table, both gone after 90 days.
- **Reports panel** (`GET /admin/reports`, `GET /admin/reports/{reportId}`), the owner's as every
  Admin panel is: the newest 200, each with its account's email from the user pool (or "Signed
  out"), the app's version, environment and platform, its time, its reference (the id's first 8
  characters, which the app tells its sender) and its note; Show reads it whole under its row (each
  log to open), Save writes it as a JSON file the owner chooses.

Cost: three functions within Lambda's free tier, a few items and an object of up to 256 KB a report.
### Site outcomes, as built

The captain's ask (firstmate's brief, `data/pq-run-telemetry`): keep tabs on the errors of
customers' runs, to see at once which sites failed or changed and need updating. Reporting only:
the owner sees which sites fail or changed and decides what to fix; nothing turns a site off.

- **Told after each site** (`src/main/siteOutcomes.ts`, `src/main/api/siteOutcomeService.ts`): a
  customer build's run, single or YOLO, says how it left its site: `made` (an account made, a
  prequalification or quote done), `account-exists`, `ready` (a hard-pull application filled for
  the user to submit, which the app never does), `skipped` (a bot wall it ended at, or an
  anti-spam list with the address), `failed` or `needs-you`, and for those a category in a word
  (a bot check, the connection blocked, an Access Denied page, the anti-spam list, the time limit,
  the site unreachable, the page not as the site's file expects, an emailed code, a question,
  something to review, anything else) and its reason in a line. With the site's id, the catalog's
  version, the app's version and platform, and whether it was a test run (the app's test mode,
  which submits nothing). A run stopped part way, a sidebar test, an internal build's runs (the
  checkout's sites: the owner's own runs, the spool runners and the workers adding sites) and a
  snapshot's tell nothing.
- **Nothing personal leaves.** The reason is the run's message as the ledger keeps it (redacted for
  its profile, `redactReason`), then scrubbed as a problem report's logs are (`report.ts`' `scrub`:
  every value saved in any profile on the computer, the account's email, the home folder, anything
  shaped like an email, a code or long number, a token or key), then without text in double quotes
  or after a "says:" (what a page said, a value typed), a link's path and query (its host stays),
  and past 200 characters; the backend takes out quotes, emails, links' paths and runs of 4 digits
  again (`cleanReason`). `test/siteOutcomes.test.ts` runs a filled-in profile's values through every
  shape a site writes them back in and checks the request carries none of them. Nothing names the
  account, profile, run or installation.
- **Sent quietly** (`POST /site-outcomes`, the problem reports' function, `infra/lib/reports.ts`):
  gathered for 30 seconds, 50 a request, tried again up to four times (1 to 30 minutes apart) only
  where the backend couldn't be reached or was busy, never one that may have been taken; the rest
  waiting are sent as the app quits (5 seconds at most, with the session given up). Never shown,
  never holding up a run. Signed out, those waiting are forgotten. **Only once agreed**: from every
  environment, but only for an account that accepted the privacy policy that says outcomes are sent
  (config/terms.json's `siteOutcomes`, 2026-12, which an account accepted 2026-11 is asked for at
  its next sign-in, told what changed), and while **Help improve sites** is on (the Account card,
  `src/main/improveSites.ts`, on unless turned off on that computer). The outcome service checks
  both as it keeps an outcome and as it sends, so those waiting when either turns false are
  dropped; the backend refuses an account that hasn't accepted it (`403 site_outcomes_not_agreed`),
  reading its ACCOUNT item.
- **Kept a site a day** (`backend/src/lib/siteOutcomes.ts`): one item a site and UTC day
  (`SITEOUTCOMES`, a test run's `SITEOUTCOMES#TEST`), its counts and categories added (`ADD`) and a
  few of its latest reasons, each in one of 5 slots by its hash (the same reason always the same
  slot), gone 30 days after its day. An account's day of outcomes is counted (10,000 at most) in an
  item of its own, gone the day after; it is in the account's download and goes with its deletion.
- **Site problems panel** (`GET /admin/runs?view=sites`, the Runs panel's function, a query of the
  partition; `src/renderer/siteProblems.ts`): the owner's alone. **Worse than usual** first: the
  sites whose last 3 days' runs made or found an account at least 30 points less often than the 27
  days before (3 and 10 runs in them at least), the most first, with both rates; then **Most
  problems this week**, by failures. Each row has the site's name, its file (opened on GitHub, its
  path the site's id), the week's outcomes and problems by category, and under Show its latest
  reasons with the app's version, platform and catalog. **Customers' runs** or **Test runs**.

No function or integration of its own: the one POST is a route through `POST /reports`'
integration, with its own permission, as the stack's resources are few (499 of 500 in prod after
it). Cost: within Lambda's free tier; an update a site for each request (a few a run),
cents a month at thousands of runs a day.

### Backups, as built

The captain's ask (firstmate's brief, `data/pq-cloud-backup`): an encrypted backup and sync of the
profiles, against a lost or dead laptop, in place of carrying the move file to a new computer, that
only the user's passphrase unlocks.

- **Sealed on the computer** (`src/main/backup.ts`, on the move file's own sealing,
  `src/main/passphraseSeal.ts`): the user turns backup on in the profile card with a passphrase,
  typed twice, at least 12 characters, told plainly that without it the backup can't be restored,
  by them or by OneProfile, and agreeing to that. A key is made from it with scrypt (128 MiB) and
  a random salt, once a computer, and kept on the computer encrypted with the OS key as the
  profiles are (`userData/backup/<userId>.bin`); the passphrase is never kept. Each upload is the
  account's profiles as the move file carries them (each profile's values and site ledger, with
  its name and a sync id), gzipped and sealed with AES-256-GCM under a new IV; its header (which
  backup, how its key is made) is the cipher's additional data. Gmail, YOLO history, test outcomes
  and anything of the computer are never in it.
- **Kept, never read** (`infra/lib/backups.ts`, `backend/src/lib/backups.ts`): one object an
  account, `backups/<userId>/profiles.bin`, in a private, versioned bucket of its own. The
  functions only say where it is (`GET /backup`), list its versions, sign links for a few minutes
  to download a version or upload a new one, and delete it. An upload's link fixes its size (32
  MB at most), its SHA-256 (S3 refuses other bytes) and the version it replaces: `If-Match` the
  ETag the app last synced, or `If-None-Match: *` for the first. S3's conditional write refuses it
  (412) where another computer uploaded first, so no computer's upload is ever written over
  another's unseen, and the bucket's policy refuses any `PutObject` that names neither, whoever
  signed it. The bytes go straight between the app and S3, never through a function.
- **Rolled back**: every upload is a version. One replaced is kept 30 days, and the 10 replaced
  last however old (`noncurrentVersionExpiration`, `noncurrentVersionsToRetain`). **Restore an
  earlier backup** downloads one (`GET /backup/versions/{versionId}`), opens it with the computer's
  key and imports the profiles chosen, as a move file's are; the next upload makes them the
  newest.
- **Synced** (`src/main/backupSync.ts`, `src/main/backupMerge.ts`): the app's own process alone,
  while it is open for the account, never a command-line run or a spool runner (whose outcomes it
  backs up as it finds them). A sync downloads the backup where its ETag isn't the one last
  synced, merges it three ways with this computer's profiles and the profiles as they were then
  (kept with the key), applies what changed with each profile's files locked, and uploads the
  result where it differs. It runs 20 seconds after the profiles last changed (never more than 10
  minutes after the first change, so a long YOLO run is backed up as it goes), every 5 minutes for
  the other computers' changes, as the window is focused, and at **Back up now**. What changes the
  profile in use waits while its editor is open, and removing it waits while a site runs.
- **Nothing changed on both sides is lost**: a profile is the same on every computer by its sync
  id (`profiles.ts`). Its site ledger merges site by site (the later run's record, with what is
  kept once known); its saved site passwords, Site questions answers and remembered answers merge
  one by one; its details (the editor's fields) merge as one, as they go together. Changed on one
  side, taken; changed differently on both, a conflict: this computer's profile stays as it is
  (with the other's outcomes merged in), and the other's is added beside it as a copy, named for
  that computer ("Sam (Work PC)"); the profile card asks on every computer which to keep (this
  one, the copy's details and outcomes in its place, or both) until one does. A profile deleted
  on one side and changed on the other is kept, changed; deleted and unchanged, deleted everywhere.
  Two computers whose profiles are the same never upload in turn: the order isn't compared.
- **The plan's computers**: every route but the delete needs the account's checks (terms, not
  disabled, a trial or plan) and one of its active devices, not the session, so a computer that
  doesn't hold it still backs up what it changed. **Delete backup** (`DELETE /backup`) needs only
  a sign-in that isn't signed out or removed, whatever the account's state: it is the account's own
  data. It deletes every version and marker for good, and each computer still syncing says so at
  its next check and stops, never uploading it again.
- **On a new computer**: after sign-in the profile card says the account has a backup; its
  passphrase opens it (a wrong one opens nothing and changes nothing), and its profiles come in
  as a move file's would, a profile of the same name kept beside this computer's or put in its
  place as chosen, the new computer's empty profile going. From then on that computer syncs.
- **Account deletion** removes the backup: `DELETE /account` (the Account card's **Delete account**)
  calls `deleteBackup(userId)` in `backend/src/lib/backups.ts` before it deletes the user, every
  version gone, as `DELETE /backup` does, and the app forgets the key and sync it kept of it; an
  account closed on request is the admin script's `backup <user> --delete`. **Download my data**
  (`GET /account/data`) lists the backup's versions, each one's size and time.

Cost: five functions within Lambda's free tier, and an S3 object an account: a few hundred
kilobytes a version, about $0.02 a GB-month, with a version every few minutes only while the
profiles change. About 100 customers with 30 days of versions: under $0.10 a month.

### Phase 5, as built (step 9 of the captain's list): one session at a time

The session lease, with the captain's decision that a second computer may take it over (at first
after an emailed code; since 2026-10-14 with none, its user asking). Built as planned, with the
differences called out.

Backend (`backend/`):

- **The lease** (`src/lib/session.ts`, pure, and `POST /sessions/lease`, `sessionsLease.ts`): taken
  when none is running, renewed for the installation holding it (one conditional put, access
  pattern 8), 5 minutes from each renewal, renewed every 2 minutes (`renewEverySeconds` in the
  answer, so it can change without an app release). Every process of the installation passes the
  put's condition, so the app, a spool runner and command-line runs on one computer share the one
  lease and never conflict, however many renew at once; a renewal keeps the holding's `sessionId`,
  and a process that took it with another is answered the one there is. Times are the server's.
- **Held by another computer**: `409 session_in_use` with `heldBy`: its name and platform as it
  registered, when it took the session and when it was last seen (its last renewal); `410
  session_lost` for a renewal of a lease that ran out here and was taken since.
- **Taking it over** (`{"takeOver": true}`), from an active device of the account: the lease moves
  here at once (a conditional put on the holding read), recording `takenOverFrom` and
  `takenOverAt`, and the function logs it. When none holds the session, it is just taken.
- **The computer that lost it is told** at its next renewal, or its next request on any route that
  needs the session: `409 session_taken_over` with `takenBy`, while that lease runs.
- **Every route that does something needs the session**, through the shared account check
  (`checkedAccount`'s `session` option, on by default for a route that needs an active device):
  `403 session_required`, last of the checks. `POST /profiles/claim` today, and `GET /sites` once it
  lands; `GET /me`, the device routes, `POST /terms` and the lease routes don't. `GET /me` answers
  `session` (`HELD`, `HELD_ELSEWHERE` with `heldBy`, `NONE`).
- **Giving it up** (`DELETE /sessions/lease`, `sessionsRelease.ts`): a conditional delete, by the
  installation holding it from its bound sign-in only. Removing a device frees a session it held.
- The administrator's `show` lists the lease, with whom it was taken over from.

App (`src/main/api/sessionService.ts`, `src/main/main.ts`, `src/renderer/session.ts`):

- `SessionService` takes the session once this computer is one of the account's (as the app
  starts, and after each sign-in), renews it on the backend's schedule, keeps it through a moment
  offline (asked again in 30 seconds: the backend's 5 minutes decide), renews at once as the
  computer wakes, and gives it up as the app quits (a few seconds at most) or signs out. A process
  that never took it, a command-line run say, takes it the first time a route answers `403
  session_required` (`ApiClient`'s `retake`), and the request is made once more.
- **"In use on another computer"**: a screen over the whole window, in the app's card style, with
  the other computer's name, platform and when it was last seen; **Use it here instead** moves the
  session here at once (a refusal said in words), and **Cancel** closes it, leaving a line on the Account card ("In use on SAMS-WORK-PC", **Use it here instead**). Taken
  over from this one, it says so ("OneProfile moved to another computer"), and to change the
  password if that wasn't the customer. The site panel, a native view, is hidden under it. Asked
  again as the window comes back (at most once a minute), as the other may have quit.
- **Runs stop gracefully** once the backend says another computer has the session: a YOLO run and
  a health check start nothing more, a run waiting on the user ends where it is, and every other
  run ends before its next page step (`AdapterContext.checkpoint`, called by the step filler between
  pages), never with a form half done, its status saying why; one that reaches no step ends 2
  minutes on. A new run doesn't start while another computer has it ("OneProfile is in use on …"),
  the session asked again first. Signed out, offline, or with no backend, runs go on as ever.
- Command-line, `--isolated` and spool runs share the app's installation id and session: they call
  no route that needs it today, so they never take it and are never refused by it; once one does,
  it takes the installation's lease and renews it, without fighting the app. The app keeps the
  session as it quits while a spool runner of its userData goes on.

Cost: a renewal is an API request, a Lambda invocation, a consistent query of the account's
partition and a put, and its log lines: about $1.70 a month at 100 customers, measured on dev
(Cost, above).

### Phase 6: what the backend protects

A client-side check can always be patched out, so what deserves protecting is what the
subscription gives that a copied app can't have:

- **The site catalog.** The app's value is its 690 site adapters, and sites change every week
  (this repository's history is mostly keeping them working). Today they are bundled into the
  app; the app can already load a sites bundle built elsewhere (`src/main/siteBundles.ts`). The
  backend would serve the current catalog to authorized devices holding the session lease only,
  signed with a key held in AWS KMS ($1 a month), with the app checking the signature against a
  public key it ships with before loading it. A copied or patched app keeps the catalog it had,
  which goes stale within weeks. Code the app runs must never load unsigned.
- **Site health.** Which sites changed or show bot checks, gathered from health checks: a feed for
  authorized devices.
- **Unusual use and the profile limit** (measures 6 and 7), with CloudFront in front of the API.
- **The authorization itself.** The app holds the lease while it runs (step 9, built), and a short
  grace period offline (a decision to make: today, offline changes nothing, and only the backend's
  answer that another computer has the session stops runs).

What should **not** move to the server: anything that needs the profile, such as answering a
site's questions or filling its forms, as that would send the profile off the computer.

### Phase 6, as built: the site catalog (step 5 of the captain's list)

Built as planned, with the differences called out.

- **Two builds of the app.** `node build.mjs` builds the internal app, as before: every site of
  `src/main/sites/` in it, and `dist/sites.js` for another checkout's spool runner. It is the
  owner's (command-line, `--isolated`, test-mode and spool runs, the spool runners, which build
  master, and the workers adding sites), so none of them changed. `PQ_BUILD=customer node build.mjs`
  builds the customer app: an empty registry (`src/main/noSites.ts`) in place of the generated
  one, the build failing if any file of `src/main/sites/` gets in anyway, and no `dist/sites.js`
  (`src/main/buildMode.ts`). `npm run release` builds customer, and refuses to package or publish
  a build holding a site recipe: a sites bundle, a source map naming a site file, or a script with
  a site's start page in it, checked in `dist/` and again in each packaged app's `app.asar`.
- **The catalog** (`scripts/catalog.mjs`, `src/main/catalog.ts`) is the bundle `dist/sites.js` is:
  every site file with the engine code they import, about 0.9 MB, as one CommonJS script. Its
  manifest says what it is (`format`, the catalog format the app and the script agree on;
  `version`, its build time and the start of its SHA-256, `20261014T164148Z-efaeb03955e5`; the
  environment; the SHA-256 and size; the count of sites; the commit), and KMS signs the manifest's
  exact text (ECDSA P-256 over SHA-256, `RAW`). The bucket holds `catalog/<version>/sites.js` and
  `catalog/<version>/catalog.json` (the manifest and its signature), never replaced, and
  `catalog/current.json`, the one handed out, written last.
- **Publishing**: `npm run catalog` (`PQ_ENV` the environment) builds the catalog, checks the site
  files as the build does, and when its script differs from the one published, signs it, checks
  the signature with the app's own check against `config/backend.json`'s public key (a catalog the
  app would refuse is never published) and uploads it. GitHub Actions runs it as each deploy's
  last step (`.github/workflows/deploy.yml`): dev's on every push to master, staging's and prod's
  when run by hand, through GitHub's OIDC and the environment's publisher role, with no AWS key
  stored anywhere. The deployer can publish from a laptop, as the release is.
- **`GET /sites`** (`backend/src/handlers/sites.ts`) is a route that does something: the account
  checks (terms, an account that may use the app) and an active device of the account
  (`checkedAccount`), then the current catalog (`current.json`, read again every 30 seconds a
  container) with a link to its script that S3 honours for 5 minutes, signed with the function's
  own credentials. The catalog is a link and not the answer's body: at 0.9 MB, and growing with
  every site, it would be most of Lambda's 6 MB answer, billed by API Gateway in 512 KB parts, and
  every check would carry it; a link keeps each answer about 2 KB and the download out of Lambda.
  The answer is the authorization too: from the server's time, the app may use its copy for 24
  hours without the backend (the captain's decision). With `If-None-Match` naming the version the
  app has, it answers 304, nothing to download, the authorization in its headers. It needs the
  session too (step 9): the app takes it and asks again; with the session on another computer, the
  catalog is refused and put away (`session`), and asked for again once the session is back here.
- **The app** (`src/main/api/sitesService.ts`): a customer build asks for the catalog at the start,
  at each sign-in, once the terms are accepted, once this computer is an active device, and every
  30 minutes while it runs. A new version's manifest is
  checked first, its script downloaded from the link, checked against the manifest, run, and kept
  with the manifest and signature in `userData/catalog/catalog.bin`, encrypted with the OS key
  (`safeStorage`) as the profiles are. The authorization is kept beside it (`access.bin`, encrypted
  too): the server's times and when the answer came by the computer's clock, a clock that may not
  go back (the latest time seen is kept, and a process counts with its own monotonic clock), so the
  copy may be used for the server's 24 hours from when the answer came, and not a moment longer
  however the clock is set. Offline, the copy runs within that day; past it, or once the backend
  refuses the account (signed out, the terms, a disabled or expired account, a computer that isn't
  an active device), there are no sites until the backend lets the account have them again, and
  the site list says why in a sentence (the Account card shows the account's status, step 6). A
  catalog that doesn't check out is refused, and the one before it kept; it is logged in
  `logs/errors.log`.
- **The renderer** gets what it got before, each site's id, name, kind, domain and category, and
  where the list comes from (`sites:status`, `sites:changed`): never a catalog's code.

What stays the same: site files are still added one a file (adding-a-site.md); they reach
customers by being merged to master, from where the workflow publishes them, and the catalog's
engine code with them. A change to what a site's code calls on the app (`AdapterContext`, `Cdp`)
that an older app lacks raises `CATALOG_FORMAT` (`src/main/catalog.ts`): an app takes only
catalogs of its own format, and says to update it.

### Phase 7: distribution and updates

In place, except the release workflow:

- **The bucket and CloudFront** (`infra/lib/distribution.ts`, one an environment): private,
  versioned and encrypted, read only by its distribution (origin access control), HTTPS only, at
  CloudFront's own domain, and in prod at `oneprofileapp.com` too, the site's address
  (deployment.md, "The site's domain"). Its layout:

  | Path | What | Cached |
  | --- | --- | --- |
  | `releases/latest.yml`, `releases/latest-mac.yml` | The update feeds, as electron-updater reads them | a minute |
  | `releases/OneProfile-<version>-win-x64.exe`, `-mac-universal.dmg` and `.zip`, and their `.blockmap`s | Each release's installers, never replaced | a year |
  | `releases/OneProfile-<version>-mac-universal.zip.sig` | The release's signature of the Mac's zip, which the app checks before installing it | a year |
  | `releases/OneProfile-latest-win-x64.exe`, `OneProfile-latest-mac-universal.dmg` | The newest installer under a name that stays, to link to | a minute |
  | `legal/terms-of-service.html`, `legal/privacy-policy.html`, and each version's copy in `legal/<version>/` | The terms and privacy pages (`npm run legal`, deployment.md section 13) | 5 minutes |
  | `index.html` (served at the distribution's root, its default root object), `pricing`, `downloads`, `contact` | The site's pages (`npm run site`, deployment.md "The site") | 5 minutes |
  | `site/<name>-<hash>.webp` | The site's pictures, never replaced | a year |

- **The release script** (`npm run release`, `scripts/release.mjs`) builds the installers for an
  environment and uploads them with the credentials at hand (the releaser's in GitHub Actions, the
  administrator's on a laptop): a version's files first, then
  the latest-named copies, the feeds last, so no app reads a feed naming a file not there yet.
  It refuses a version not higher than the one published. Before uploading anything it signs the
  Mac's zip: a statement of its name, size, SHA-512, version and environment
  (`src/main/updateSignature.ts`), signed with the environment's catalog key and published beside
  it as `<zip>.sig`. How to run it: deployment.md, "Publishing a release".
- **The app's updater** (`src/main/updates.ts`, electron-updater's generic provider) reads its
  environment's feed, `<downloadsUrl>/releases/` from `config/backend.json`, with no credentials:
  on start (after 10 seconds) and every 4 hours. On Windows, installed with the installer, it
  downloads the update in the background and shows "Restart to update", which waits while a run
  goes on; quitting installs it too. On a Mac (from 1.2.8) the same, by the app's own updater
  (`src/main/macUpdates.ts`), as Squirrel.Mac, electron-updater's, won't install an app without an
  Apple Developer ID: it downloads the zip, checks its SHA-512 against the feed and the release's
  signature against the key the app is built with, unpacks it with `ditto` and checks the app in it
  (bundle id, version, `codesign --verify`, OneProfile's own signing identity), and on the restart
  or quit a script left running after the app moves the old copy aside, the new one in its place
  (the old one back if that fails) and opens it. What the app downloads itself carries no
  quarantine flag, so Gatekeeper doesn't ask again. Where the copy can't be replaced (run from the
  disk image, from where macOS moved it, or from a folder the account can't change), where a
  download doesn't check out, and from the Windows zip, it shows "A new version is available" with
  a link to the download, and on a Mac why. Command-line, `--isolated` and spool runs,
  `--test-mode`, the checkout's `npm start`, and `PQ_UPDATES=0` or `--no-updates` never check. A
  failed check is logged (`logs/updates.log` in userData) and tried again at the next one.
- **No Apple or Microsoft signature** (the captain's decision). Windows SmartScreen warns about
  an unrecognized app on download and first run, and macOS refuses an app from an unidentified
  developer until it is allowed in System Settings > Privacy & Security (windows.md and
  deployment.md show both steps). The Mac build is signed with OneProfile's own self-signed
  identity, which Gatekeeper doesn't know (deployment.md, "The Mac's signing identity"): its
  updates must carry it, and the key to the saved data is read by OneProfile Keychain, a helper
  whose cdhash every release keeps, so macOS asks once, not at each update. Updates are checked
  by the SHA-512 in the feed, which catches a damaged download but not a replaced one, so the
  bucket's `releases/` is written by the releaser and the account's administrators alone; a Mac's
  update is also checked against the release's signature (the catalog key's), so whoever could
  change the bucket or CloudFront but not sign can't have a Mac install anything. Windows'
  installer has no such signature yet.
- **From GitHub Actions** (`.github/workflows/release.yml`), run by hand from master with the
  environment's name typed: a Mac runner builds both platforms and publishes them with the
  environment's releaser role, which may read the stack's outputs, list the bucket, read and
  write its `releases/` and sign with the catalog key, and nothing else (deployment.md, section 12), so a release never needs
  anyone's laptop (but an environment's first, until its stack has the list grant: prod's, on
  2026-10-16, went from a Mac).

### Phase 8: payments, with Stripe

- A `PaymentProvider` interface in the backend (create a checkout, open the customer portal,
  verify and parse a webhook), implemented for Stripe: Checkout for subscribing, the Customer
  Portal for cards, plan changes and cancelling. With Stripe the sales tax and VAT obligations
  stay the captain's (Stripe Tax can calculate and collect them, for a fee).
- `POST /billing/checkout`, `POST /billing/portal` and `POST /webhooks/stripe` (open, as Stripe
  calls it, but every request's signature is checked against the secret, and events are
  deduplicated as above), in `payments.ts`. The webhook function is the only one granted the secret.
- Subscription states from Stripe's events (`checkout.session.completed`,
  `customer.subscription.updated` and `deleted`, `invoice.payment_failed`), with the PAST_DUE
  grace period decided.

### Phase 8, as built (step 8 of the captain's list)

Built as planned, with the differences called out. Stripe in test mode only, with the owner's test
key; staging and prod are set up at launch (deployment.md, section 9). Its plans, prices, portal settings and
the app's buttons were since replaced by Pro and Run ("OneProfile Pro and Run, as built", below).

Backend (`backend/`):

- **The provider**: `src/lib/payments.ts` holds the interface and the rules; `src/lib/stripe.ts` is
  Stripe, through its own SDK at the API version the SDK is pinned to (`2026-09-30.endive`), which
  the webhook endpoint is made with too, so every object has the shapes the code reads (a
  subscription's period is on its item; an invoice's subscription under `parent.subscription_details`).
- **Prices by lookup key**: `oneprofile-starter-monthly` ($39.99) and `oneprofile-pro-monthly`
  ($59.95), monthly, in US dollars, on the products `oneprofile-starter` and `oneprofile-pro`. The
  setup script (`scripts/stripe.ts`, `npm run stripe`) makes them, and a changed price anew (a
  price's amount can't change), moving the lookup key to it and archiving the old. No price id is
  written in code.
- **`POST /billing/checkout {plan}`** (api-contract.md): the account's own Stripe customer, made
  at its first checkout (with an idempotency key of its user id, so two requests at once get one
  customer) with its verified email for receipts, and linked to the account (`providerCustomerId`,
  GSI1); then a Checkout session for the plan's price, the user id its `client_reference_id` and in
  the subscription's metadata, any open one of the customer's closed first. An account with a
  subscription on in Stripe is never sold a second: it is sent to the portal, straight to the move
  to the plan where that can be made. Not behind the account checks, as an expired account must be
  able to subscribe from any of its computers; the terms must be accepted, and a disabled account
  can't.
- **`POST /billing/portal`**: Stripe's customer portal with one of two settings the setup script
  makes (found by their metadata): every plan, or none down to Starter while the account has more
  computers or people than Starter allows (the terms say those must be removed first). Both let
  the card be changed and invoices be seen, a move between the plans be made at once with credit
  for the unused time (as the terms say Stripe shows before it is confirmed), and the subscription
  be cancelled at the period's end, nothing refunded. Open before a new version of the terms is
  accepted, and to a disabled account: the terms let anyone cancel.
- **`POST /webhooks/stripe`**: the signature checked with the SDK over the exact bytes API Gateway
  passes (decoded from base64 where it says so), with 5 minutes' tolerance, before anything else is
  read; then for each event it acts on, the subscription read again from Stripe, its status mapped
  (api-contract.md), and written with the event's id in one transaction (access pattern 7). While
  the stack's secret is its placeholder, every request is refused.
- **Pages to come back to**: `billing/success.html`, `cancel.html` and `done.html` on the
  environment's downloads distribution (`npm run billing-pages`), in the terms' page style, each
  saying to return to OneProfile.
- **The owner's and testers' accounts** are never offered a checkout or billed: the checkout asks
  `neverBilled` (`accountState.ts`, the owner known by the caller's token) and refuses them (`403
  billing_exempt`), and the app shows them no billing button. The portal stays open to a tester
  with a subscription from before, so it can end it; the webhook writes that subscription as Stripe
  says, the `TESTER` state winning over it while the grant runs.
- Not built: refunds (the terms give none), Stripe Tax (the captain's later choice: the prices are
  made with no tax behavior, so either can be set later), and disputes, for which an administrator
  disables the account, as before. Stripe is the payment processor, as the terms say: each Checkout
  turns off Managed Payments (Stripe as the merchant of record, which a new Stripe account turns on
  by default, and which would also handle sales tax), another later choice of the captain's, which
  would change the terms.

Infrastructure (`infra/lib/payments.ts`): the three functions, each with its own role and only its
own calls (the resources table) and 25 seconds for Stripe's calls in a row, within API Gateway's
30; the webhook's route open; the environment's Stripe key named in `environments.ts`
(`stripeSecretKey`) and in the `StripeSecretKeyName` output.

App (`src/main/api/upgradeService.ts`, `src/shared/plan.ts`, `src/renderer/account.ts`): the trial's
and an expired account's panels offer **Get Starter** and **Get Pro** (the prices in their text), a
Starter account at its computer limit **Upgrade to Pro**, a past-due one **Fix payment**, a
cancelled one **Resubscribe**, and a paid plan's line **Manage**. Each opens the page the backend
answers in the system's browser and says so under the panel; `GET /me` is then asked again every 5
seconds for 2 minutes and every 20 seconds up to 10 minutes, stopping once the plan changes, and at
once when the window comes back. The card shows only what `GET /me` says.

Cost: three functions within Lambda's free tier, Stripe's key in Secrets Manager ($0.40 a month an
environment), and Stripe's own fees on each payment.

### OneProfile Pro and Run, as built

Run's billing at the month's end was since replaced: each run is charged as it starts, and Run is
$19.95 ("OneProfile Run, charged as each run starts", below).

The captain's change: one plan a month and one billed by the run, in place of Starter and Pro.
Firstmate's recommended choices, made under the captain's full control: Pro keeps Pro's price and
limits; Run is $9.99 a run, 1 computer and any number of people's profiles (the captain's
words: no limit on profiles, each profile's pass its own run); the 24-hour trial stays Pro's, once an
account and a computer; the owner and testers are never billed, as before.

| | OneProfile Pro | OneProfile Run |
| --- | --- | --- |
| Price | $59.95 a month, paid ahead | $9.99 a run, invoiced at the month's end |
| Computers, people, removals in 30 days | 2, 2, 2 | 1, any number, 2 |
| Stripe product, price lookup key | `oneprofile-pro`, `oneprofile-pro-monthly` (licensed) | `oneprofile-run`, `oneprofile-run-per-run` (metered on the Billing Meter `oneprofile_run`) |

**A run** is one YOLO pass over every section (prequalifications, sign-ups, simple sign-ups and
quotes) for one profile, or one site run by itself (the captain's words: YOLO should run all the
sections once for one charge). Within 24 hours of a billed pass's start, every YOLO start of the
same profile (the pass's other sections, a Continue, a pass over Needs you, a section again) and
every site it runs alone is part of it; within 24 hours of a billed site run alone, running that
site again is. A YOLO run started within a pass's day runs on past it uncharged: only starts are
billed. The app says each run as it starts, the backend alone decides what bills, and the app shows
what the backend counted.

Backend (`backend/`):

- **Plans** (`src/lib/plans.ts`): `pro` and `run`, `METERED_PLAN` the one billed by the run, Run's
  `maxProfiles` null (any number, as the owner's; an override can still set one); the trial and
  testers stay Pro's. `PLAN#run` is seeded the first time it is asked for; `PLAN#starter`
  stays in the table, read by nothing. A subscription item still naming Starter (dev had none)
  answers plan null, its entitlements nothing.
- **`POST /runs`** (`src/handlers/runsStart.ts`, the rules and table in `src/lib/runs.ts`), behind
  the account checks, from the device holding the session: `{runId, kind, profile, site}`, a UUID
  the app makes for each start, `yolo` or `site`, and codes of the profile and (for a site alone)
  the site: the app's HMACs with a key that never leaves the computer, so the backend tells
  profiles and sites apart without learning which they are. On Run's Stripe subscription
  (`meteredCustomer`: active, past due within its grace, or cancelled with its period on), a start
  a billed run of the last 24 hours covers (`retryOf`: a pass of the same profile; for a site
  alone, also its own billed run alone) is a retry; any other is new: its record put `pending`
  (access pattern 15), then Stripe told (a meter event of 1, identifier `<userId>.<runId>` and an
  idempotency key of it, at the record's time), then one transaction marks it billed, keeps what
  it covers for 24 hours (`COVER#`) and counts it in the account's `USAGE`. The same run id again is answered as the first
  time, Stripe told again only while it is `pending` (its identifier makes that one event): a
  retry after a timeout, or after a crash between Stripe and the table, bills once. Should Stripe
  not answer, the run isn't counted (500), and the app doesn't start it. Any other account's run
  writes nothing (`not_metered`).
- **`GET /me`** says Run's `account.usage`: the runs billed in the subscription's period (`USAGE`
  while its `periodEnd` is the subscription's `currentPeriodEnd`, else 0) and `centsPerRun`, for
  the card's estimate. Stripe's invoice is what is charged; Stripe's meter counts what it was told.
- **A move between the plans** (`POST /billing/checkout` with the other plan): Stripe's customer
  portal can't update a subscription with a price billed by use, nor move one to such a price, so
  it is a Checkout for the other plan, its subscription's metadata naming the one it replaces. The
  webhook, once the new one is active and written, ends the old one at once (`endSubscription`:
  prorated and invoiced now, Pro's unused time a credit on the customer's balance that Run's
  invoices take, Run's runs so far invoiced), so the old one's ending, a later event, changes
  nothing. Ending it is tried again at the event's retry if Stripe failed. A move to Run with 2
  computers is refused (`409 plan_too_small`) until one is removed, and one to Pro with more than
  its 2 people (who can't be removed); past due or unpaid, the portal comes first, to fix the card.
- **The portal** has one settings, `manage` (`PORTAL_SETTINGS`): the card, the invoices, cancelling
  at the period's end, and renewing; no plan updates. Cancelling Run keeps its runs metered until
  the period's end, which invoices them with the period's last invoice; then the account is
  `EXPIRED` and `POST /runs` refuses it (`account_expired`). A failed invoice is past due with the
  same 3-day grace as Pro's.
- **The setup script** makes the meter, Run's product (its unit "run", which Checkout and invoices
  show) and price, the `manage` settings, archives Starter's product and prices (never deleted:
  their subscriptions and invoices refer to them) and turns the settings of the plans before off,
  but the account's default, which Stripe won't turn off: that one is made as `manage` is. Dev's sandbox had no Starter subscription to map
  or cancel; staging and prod had no Stripe setup yet, so theirs makes Pro and Run from the start.

Infrastructure (`infra/lib/payments.ts`): the `runsStart` function, its own role granted the table's
`Query`, `GetItem`, `PutItem` and `UpdateItem` (its transaction's) and Stripe's key alone, 25 seconds
as the other payment functions, and `POST /runs` behind the Cognito authorizer. The portal's
function no longer reads a plan: `Query` alone.

App: `src/main/api/runService.ts` says each run before it starts (`chargedForRun` in `main.ts`: a
YOLO start for a section's YOLO run, an Everything run of every section's sites (one start
however many sections it runs), their Continue and a pass over Needs you; a site alone for a
site run from the list and each spool runner's job; never a test run), trying again with the same run id on no answer; only an account the backend
last said is on Run (`SubscriptionService.last`) waits on the answer, and doesn't start a run that
couldn't be counted, saying why. A second start while one is being said is refused. Its key is
`userData/run-key.json`, 32 random bytes, kept like the installation id. The Account card
(`src/shared/plan.ts`, `src/renderer/account.ts`) offers "OneProfile Run · $9.99/run · 1 computer · no
profile limit" and "OneProfile Pro · $59.95/mo · 2 computers · 2 profiles" (each its name over its terms) with a
line saying what a run is; a paid plan's line has **Switch to Run** or **Switch to Pro** under
Manage; Run's line says when it bills, and under it its runs this month and what they come to;
at Run's computer limit, the panel offers **Switch to Pro**.

Checked end to end on dev with Stripe's test mode and test clocks (deployment.md, "Deployed so far",
"dev, OneProfile Pro and Run").

Cost: one more function within Lambda's free tier, a request a run, and Stripe's own fees.

### The free trial, as built

The captain's change (2026-10-15): the 24-hour trial is a trial of 30 free sign-ups instead.

- **What it is** (`backend/src/lib/plans.ts`): once an account and once a computer, as before (the
  `TRIALCOMPUTER#` claim, by the machine key), of Pro's computers for one profile
  (`TRIAL_PROFILES`: `GET /me`'s `entitlements.maxProfiles` is 1, whatever the overrides) and
  `TRIAL_SIGNUPS` (30) sign-ups: sign-up and simple sign-up sites alone. Prequalifications and
  quotes need a plan. The clock never ends it; its sign-ups do. Its size is written on its `TRIAL`
  as it starts (`signups`), so a trial keeps the number it began with. A `TRIAL` from the 24-hour
  trial (dev and staging only) is a trial of 30, none taken.
- **Each sign-up takes one as it starts** (`POST /trial/signups`, `src/handlers/trialSignups.ts`,
  access pattern 2): one a site and profile, by the app's codes (`runService.ts`, as `POST /runs`
  has them), so a retry or a run again takes none; the first sign-up sets the profile, and
  another's is refused (`trial_one_profile`). Taking it before the site runs, rather than once it
  ends, is what keeps a YOLO run's parallel lanes from passing 30, and stops the run before a 31st
  form rather than in the middle of one. A site taken before can always run again for free.
- **The last one** (`usedUpAt`): no new site after it (`trial_signups_used`), and the account is
  let in `TRIAL_FINISH_MINUTES` (60) more so the sign-ups running then (the other lanes, the last
  one's emailed code) finish, as the gate closing would stop them; then `EXPIRED`, `trial_ended`.
- **The app** (`src/main/main.ts`): every real run of a sign-up site asks first (`trialRefusal`: a
  single run, each of a YOLO run's sites, a spool job, a command-line run), and a site refused isn't
  run or recorded. A YOLO run stops there (`Settled.stop`, `src/main/yoloQueue.ts`): those running
  finish, the rest stay queued for Continue, and the run says why (`YoloRun.stoppedFor`). On the
  trial, a prequalification or quote, a YOLO run of their sections and any run with no sign-ups
  left are refused before they start, in words (`TRIAL_SIGNUPS_ONLY`, `TRIAL_USED_UP`). The Account
  card counts the sign-ups left after each one; with none left the gate shows the plan choice as
  soon as nothing runs. The countdown is gone.
- **Terms**: section 5 says the 30-sign-up trial. Its substance on payment (none for the trial, no
  plan by itself) didn't change, so the terms' version stays 2026-10.

### OneProfile Run, charged as each run starts

The captain's change: "No we charge right away. They can run up runs and never pay if they lock
their card", and then "Let's charge 19.95 per run". Run billed at the month's end let a customer
start runs and lock the card before the invoice; now each run is charged on the saved card as it
starts, and the app starts it only once the charge went through. The captain's choices (relayed by
firstmate): no refunds but a run that never started, and a move from Pro to Run takes effect when
the Pro month paid for ends, nothing prorated or refunded.

| | OneProfile Pro | OneProfile Run |
| --- | --- | --- |
| Price | $59.95 a month, paid ahead | $19.95 per profile per run, charged when the run starts |
| In Stripe | product `oneprofile-pro`, price `oneprofile-pro-monthly` | product `oneprofile-run`, no price: a card saved (Checkout in setup mode), and one PaymentIntent a run |

A run is still one YOLO pass over every section for one profile, or one site run by itself, and a
start a charged run of the last 24 hours covers (a pass of the same profile; a site alone, that
site's) is a retry, charged nothing. A pass is one profile's, so its charge is $19.95.

Backend (`backend/`):

- **Choosing Run** (`POST /billing/checkout` with `run`): a Checkout session in setup mode (cards
  only, Apple Pay among them; Link hidden, as its bank payments settle in days), no subscription,
  nothing charged; the page says what each run is charged. The webhook, on
  its `checkout.session.completed`, reads the session again, makes its card the customer's default
  (`invoice_settings.default_payment_method`, which every run is charged on), and with no
  subscription of the customer's on, writes Run's `SUBSCRIPTION` item (`ACTIVE`, `plan` `run`, no
  subscription id), on from then until the account moves to Pro. Run has nothing to cancel: the
  portal changes or removes the card, and nothing is charged but a run started.
- **Pro to Run**: the same checkout saves the card; the webhook then sets Pro to end at its
  period's end (`cancel_at_period_end`, or the `cancel_at` a portal cancelling set), `proration_behavior`
  none, and marks it `oneprofile_run_from` (that end). Pro's own `updated` event writes it
  `CANCELLED` with `followedBy: run`; `accountStatus` makes it Run's `ACTIVE` from its end, by the
  server's clock, and its `deleted` event writes Run's item (`subscriptionItemFor`). A Pro renewed
  in the portal after the move has the mark taken off (`dropRunMove`), so a later cancelling ends
  it with no Run after. **Run to Pro** is Pro's checkout; once Pro is active it takes Run's place
  (Run has no subscription to end). The moves' computer and people checks are as before.
- **`POST /runs`** (`runsStart.ts`, the steps in `src/lib/runPayments.ts`, the table in
  `src/lib/runs.ts`): a new run's record is put `charging` with an `OPENRUNS` item (its money at
  stake), then the charge: a PaymentIntent of $19.95 on the customer's default card (or its newest
  card), cards only, its receipt to the customer's email, made unconfirmed with an idempotency key
  of the run (`oneprofile-run-<userId>-<runId>`) and its id recorded, then confirmed off-session
  (another key), so the record knows the payment before any money moves. Succeeded: `paid`, its
  cover put, `200`. Refused by the card: `declined` (Stripe's decline code, and words a customer
  may be told: the bank's reason where it helps, such as no funds or expired, else only that it
  was declined, as Stripe advises), its `OPENRUNS` item deleted, `402 payment_declined`; no card:
  `402 payment_method_missing`. The bank asking the customer to confirm (3-D Secure, which an
  off-session payment can't do): the off-session PaymentIntent cancelled, and a Checkout session
  in payment mode for the run alone (the Run product at $19.95, `setup_future_usage` off-session,
  open an hour from the run's start, one a run by an idempotency key), the run `confirming`, `402
  payment_needs_authentication` with its URL; the same run id said again reads the session: paid,
  its card made the default and the run `paid` on that payment; open, the same page; closed
  unpaid, `declined` (`authentication_expired`). Every step is a conditional write on the run's
  state, so two requests of one run, or a retry after a crash, charge once.
- **`POST /runs/{runId}/begin`** (`runsBegin.ts`): the app says the run's first site is starting,
  and waits on it. The run (or the run a retry is part of) `begun`, its `OPENRUNS` item deleted,
  and counted in the month's `USAGE`; from then on it is never refunded. Refunded first: `409
  run_refunded`, and the app doesn't start the site.
- **Refunds, only of a run that never started**: `POST /runs/{runId}/refund` (`runsRefund.ts`), the
  app saying a charged run failed to start before its first site, refunds it at once (`start_failed`,
  with the app's words); and the **hourly sweep** (`runsSweep.ts`, an EventBridge rule) settles
  every run whose money is still at stake a day after its start (the `OPENRUNS` items): charged
  and never begun (the app closed or crashed before its first site, and nothing started again under
  its cover in the day, which a retry's begin would have used) refunded (`never_began`); a charge
  that went through after its request gave up refunded (`charge_unfinished`); one that didn't, its
  payment or page closed and the run `abandoned`. A refund marks the run `refunding` first, so a
  begin after it is refused, then refunds in full (one refund a payment, by an idempotency key),
  then `refunded`, its cover deleted, so a run after it is charged anew. A sweep that couldn't
  settle a run fails, which alarms (`runs-sweep-errors`); the next hour tries again.
- **`GET /me`** says Run's month (UTC) of runs charged and begun (`USAGE`) and `centsPerRun`
  (1995); `account.subscription.followedBy` says a Pro moving to Run.
- **The setup script** no longer makes the meter or a price for Run: Run's product stays (the
  confirmation page names it), its metered price `oneprofile-run-per-run` is archived, the meter
  `oneprofile_run` deactivated, and in dev and staging the subscriptions still on that price are
  cancelled (nothing invoiced: their data is disposable); in prod one would stop the setup.

Infrastructure (`infra/lib/payments.ts`): `runsStart` now `DeleteItem` too (a refused run's
`OPENRUNS` item) and `DOWNLOADS_URL` (the confirmation page's return pages); `runsBegin` (no
Stripe key), `runsRefund` (throttled as the billing routes), `runsSweep` (5 minutes) and their
routes; the hourly rule; the sweep's alarm on the environment's alarms topic.

App: `src/main/api/runService.ts` says each run (POST /runs) and answers a `StartedRun`: `begin`,
awaited as its first site starts (`beforeFirstSite` in `main.ts`, once however many sites start at
once, a failure stopping the run after that site), and `failed`, said where a charged run fails to
start before it (a YOLO run's lanes, a spool job's window), which refunds it. A card refused, none
saved, or a bank's confirmation is a payment problem the Account card shows as a panel with
**Update card** (the portal) or **Confirm payment** (Stripe's page for the run, opened in the
browser); started again after the confirmation, the same profile's run keeps its id, so the payment
confirmed is its charge. The card's buttons: "OneProfile Run · $19.95 per profile per run, charged
when the run starts", and "OneProfile Pro · $59.95/mo · 2 computers · 2 profiles"; Run's line "Run
plan · $19.95 a run", its runs this month "2 runs this month · $39.90 charged"; a Pro moving to Run
"Pro plan · Run from Nov 13", saying Pro stays on until then.

Checked end to end on dev in Stripe's test mode (deployment.md, "Deployed so far", "dev, OneProfile
Run charged as each run starts").

Cost: three more functions within Lambda's free tier, an EventBridge rule (free for schedules), an
alarm ($0.10 a month), and Stripe's fees on each run's payment (a refund doesn't return Stripe's fee).

### Editing a profile into another person

The captain's question: "What about if a user is exposing this system by just editing thier
profile information and rerunning again". Reproduced on dev first (2026-10-16, throwaway accounts
through the app's own services): the app claimed a profile's person in the background and every
run went on whatever the answer, so a Pro account with its 2 people claimed ran a profile edited
into a third and a fourth person (`POST /runs` answered `not_charged`, its begin `begun`); on Run a
profile edited into another person within the day was a `retry`, charged nothing; on the trial a
site signed up for one person ran again free for another (`taken_before`); and every move of a
partial claim (`replaces`) answered `500`, as its condition named `partial` bare (a word DynamoDB
reserves), so no profile without its SSN could get one. Now, all in the backend:

- **A run is of a claimed person.** `POST /runs` and `POST /trial/signups` carry the fingerprint
  of the person the profile is; one the account didn't claim is `409 profile_not_claimed`, on every
  plan. The app claims the profile's person before every run (the sidebar's, a spool job's, a
  command-line one's) and waits on the answer: refused, the run doesn't start, and the Account card
  says why.
- **Another person is a new person**: one of the plan's people, or past them refused
  (`profile_limit_reached`, with whether a swap could take them on). **Replace this person** (the
  card's, saying it uses one of the plan's person swaps, and asking first) gives up a person for
  them: the profile's own person before it was edited, or else one no other profile on this
  computer is (`keep`: the app's other profiles' codes). Within the plan's `swapsPer30Days` (2) in
  any 30 days, counted apart from device removals (`recentPersonSwaps`); the person given up runs no
  more until swapped back.
- **A small correction is the same person.** A whole identity's claim keeps an `anchor` (the
  backend's HMAC of the app's fingerprint of the date of birth and SSN alone): the same profile with
  its name changed and the same anchor is the same person, its claim moved, 2 such corrections in 30
  days (`recentCorrections`); a third is a new person. An address isn't part of a whole identity's
  fingerprint, so changing it was always the same person. A profile without its date of birth and
  SSN has no anchor: changing its name or address is another person (Replace this person, or the
  plan's people).
- **`replaces` is checked**: it completes only a partial claim the same account made for the same
  profile, by one with strictly more of the date of birth and SSN (`parts`), so a partial claim is
  completed at most twice; never a whole claim, another profile's or another account's. Chained
  partial claims swap nobody. A partial claim of a person also claimed in full is no longer given
  back by it, as that was a free swap: the person stays counted twice until a swap.
- **Run charges each person.** A run's cover is its person's (the claim's `person` id, kept
  through every move): a profile edited into another person between runs is a new run, charged
  $19.95; the same person (a name corrected) is still part of its pass.
- **The trial's 30 sign-ups** are the account's, counted on the `TRIAL` (never reset), and its
  computer's (`TRIALCOMPUTER#`); a sign-up is one a site, profile and person, so another person in
  the profile takes a sign-up of its own at each site.
- A test (`table.test.ts`, `runs.test.ts`) now checks every expression of the access layer for a
  reserved word named bare, from DynamoDB's list (`backend/test/reservedWords.ts`), which the
  in-memory table of the handlers' tests couldn't notice; and the claim function may delete
  (`dynamodb:DeleteItem`), which a move needs and it lacked. The runs and trial sign-up functions
  read the fingerprint secret, to key the person.

What it can't stop: a changed app can send one person's fingerprint while running another, as it
could send a made-up one before; the app's offline day (`GET /sites`'s `offlineUntil`) runs a Pro
account's sites with no backend reached, as before; and `--test-mode` on a customer build (which
stops before each submit) says no run, so Run doesn't charge it, though it still needs the person
claimed. These hold back ordinary customers, as the measures above do.

### Profile limits per account, as built

The captain's ask: let the owner set how many profiles a tester (or any account) may have, 3 or 5,
disable Add profile at it, and make sure a profile can't be edited into another person to run
past it. The plan and every rule are in [profile-limits.md](profile-limits.md); in short:

- **The limit** is the account's `ENTITLEMENTS` item's `maxProfiles` (and `maxDevices` beside it),
  set by the owner in the Admin panels: with a tester's or Business invite, or later for any
  account (`POST /admin/accounts/{userId}/limits`); "Plan default" removes it. Every request reads
  it; the app only shows what `GET /me` and each claim answered ("Profiles: 2 of 3").
- **Each save claims its person** (`POST /profiles/claim` with `draft`), so the count is the
  account's saved people, on every computer, and another person past the limit isn't saved. A
  person is still refused at every run past it (`409 profile_not_claimed`).
- **One of the name, date of birth and SSN corrected** (the other two the same) is the same person:
  a claim keeps `anchors` (its name with each of the other two) beside its `anchor`.
- **A draft is given back** when its profile is removed (`POST /profiles/release`), until its person
  runs (a run's claim, `POST /runs` or `POST /trial/signups` makes it a run's).
- **The stack's resources.** `PrequalChecker-<env>` had 487 of CloudFormation's 500; a function
  costs 7 (its role, policy, log group, the function, its permission, integration and route) and a
  route on an existing function 3. So `POST /profiles/release` is the claim's function's second
  route and `POST /admin/accounts/{userId}/limits` the testers' `DELETE`'s, each dispatching on its
  route key, as `POST /reports/signed-out` does: 493 then. `POST /site-outcomes` is the problem
  reports' function's too, through `POST /reports`' own integration (`Api.route`'s `sharing`: its
  route and permission alone, 2), and the Site problems panel a query parameter of
  `GET /admin/runs` (`?view=sites`), no route at all: with the account's email change, 498 in dev
  and staging, 499 in prod. The next feature needing a route or function of its own needs the
  stack split (a nested stack) first. Then each function's policy became an inline policy of its
  role (`InlineRole`'s `grants`, the sign-out of the user pool's trigger alone left a policy of its
  own): 64 resources fewer, 435 in dev and staging and 436 in prod, a function costing 6 and a
  route on one 3.

### Pro at $199 and Run at $50, any number of profiles but a tester's

The captain's change: "Monthly price is now updated to $199 and per run is updated to $50", and
"unlimited profiles is fine for all but testers".

| | OneProfile Pro | OneProfile Run |
| --- | --- | --- |
| Price | $199 a month, paid ahead | $50 per profile per run, charged when the run starts |
| In Stripe | product `oneprofile-pro`, price `oneprofile-pro-monthly-199` | product `oneprofile-run`, no price: one PaymentIntent of $50 a run |
| Computers | 2 | 1 |
| People's profiles | any number | any number |

- **Prices** (`backend/src/lib/payments.ts`, `src/shared/plan.ts`, the terms' section 4): Pro's
  price is a new one under a lookup key of its own, `oneprofile-pro-monthly-199`; the setup script
  makes it and archives the $59.95 price under `oneprofile-pro-monthly` (never deleted), whose
  subscriptions stay on it and are still Pro's (`RETIRED_PRICE_LOOKUP_KEYS`). A run's charge is
  `PLAN_PRICES_CENTS.run`, 5000, for runs started from then on; a run charged before keeps its
  amount, which a refund returns.
- **Profiles** (`backend/src/lib/plans.ts`): `maxProfiles` is null on Pro, Run and Business, and
  the trial takes its plan's (no more `TRIAL_PROFILES`, nor `trial_one_profile`: each profile's
  sign-up at a site takes one of the 30). Testers keep 2 people, with entitlements of their own
  (`TESTER_ENTITLEMENTS`, the account's overrides over them) rather than Pro's. Computer limits
  stay. The `PLAN#pro` items seeded with 2 people before are set to none with the admin script
  (`plan pro --max-profiles none`), as a PLAN# item counts over the code's defaults.
- **The app**: Pro's button "OneProfile Pro · $199/mo · 2 computers · unlimited profiles", Run's
  "OneProfile Run · $50 per profile per run, charged when the run starts"; Run's line "Run plan ·
  $50 a run", "2 runs this month · $100 charged". Add profile's note at the limit is a tester's
  alone: "Your tester access covers 2 people. Remove one first.", as is a refused claim's.
- **Terms**: section 4's prices and profiles, section 5's trial and section 6's run charge and plan
  moves. Prod's Stripe is still in test mode with no customer billed, so the version stays 2026-10.

### Pro yearly at $699

The captain's ask (firstmate's brief, `data/pq-annual-plan`): an annual plan, for better cash flow
and fewer cancellations, at "$699" a year. It is OneProfile Pro billed yearly: the same plan
(`plan` `pro`, its entitlements, its 2 computers), only its period and price differ.

| | Pro monthly | Pro yearly |
| --- | --- | --- |
| Price | $199 a month, paid ahead | $699 a year, paid ahead (70% less than 12 months) |
| In Stripe | product `oneprofile-pro`, price `oneprofile-pro-monthly-199` | the same product, price `oneprofile-pro-yearly-699` |

- **Prices** (`backend/src/lib/payments.ts`): `PRICE_LOOKUP_KEYS.pro` has one key an interval
  (`INTERVALS`: `month`, `year`), `YEARLY_PRICES_CENTS.pro` is 69900, and `planOfLookupKey` says
  `pro` for both. The setup script makes the yearly price as it makes the monthly one.
- **The subscription** (`ProviderSubscription.interval`, from its price's `recurring`): the
  webhook writes the item's `interval`, and `GET /me` says it (`account.subscription.interval`;
  `month` for an item written before, as every subscription was monthly then). Nothing else reads
  it: renewal, past due and its grace, cancelling at the period's end, a move to Run at the paid
  period's end, promo codes and referral credits are Pro's, a year being only a longer period.
- **Checkout** (`POST /billing/checkout {plan: "pro", interval: "year"}`): Pro's yearly price.
  **The move between monthly and yearly** is the customer portal's, as Stripe's own update of the
  subscription's one item: the portal's settings (`manage`) list Pro's two prices alone, and make
  the move at once, a new billing period starting then (`billing_cycle_anchor: now`), invoiced then
  (`always_invoice`): monthly to yearly charges $699 less the unused part of the month, the year
  running from the move (with the billing day kept, as before, it bought only the rest of a year
  from the first month's day: $545.04 for 355 days, 10 days into a month); yearly to monthly puts
  the unused part of the year on the customer's balance, which pays the first month from the move
  and the monthly charges after. Never at the period's end: a change the portal
  schedules makes a subscription schedule, which the portal then can't cancel, and which
  `moveToRunAtPeriodEnd`'s `cancel_at_period_end` would fight. The app's Switch to yearly, or to
  monthly, asks the checkout route with the other interval, which answers the portal's
  confirmation of that move (a `subscription_update_confirm` flow) for a Pro subscription on and
  renewing; Manage reaches the same move from the portal's own page. Before that, the Switch says
  what the move comes to now ("Switch to yearly · pay $564.19 today", "Switch to monthly · $641.55
  credit", with what happens as its tooltip): `GET /billing/switch` (`billingSwitch`), Stripe's
  preview of the move's invoice made as the portal makes it (`invoices.createPreview`, the same
  proration and anchor), asked as the card shows the plan, once a quote is a minute old, and as the
  pointer comes to the link. The portal's own confirmation then shows the same amounts, a second's
  proration later. Business's subscriptions are
  on their own prices of another product, which the portal's settings don't list: no move for them.
- **The app** (`src/shared/plan.ts`): "OneProfile Pro yearly · $699/yr · save 70%" beside Pro's
  monthly button on the trial's and the account's plans (the gate's and the Account card's), "Pro
  yearly · renews Oct 17, 2027" on the line, and Switch to yearly or to monthly by it; from
  Run, Switch to Pro yearly beside Switch to Pro.
- **Revenue** (the owner's Overview): Stripe's monthly amount of a yearly subscription is a
  twelfth of it (`monthlyCentsOf`), and where Stripe can't be asked, a yearly Pro's item counts $58.25.
- **Terms**: section 4's price table, and section 6's billing, renewal, cancelling, plan moves,
  the monthly-or-yearly move and its credits, promo codes on a yearly charge and refunds.

### Promo codes and referrals

The captain's ask (firstmate's brief, `data/pq-promo-referral`): "Promo codes and referrals:
Stripe promotion codes at checkout ('first month 20% off'), and a refer-a-friend credit."

**Promo codes** are Stripe's: the owner makes them in the Admin view's **Promotions** panel
(`POST /admin/promotions`, the owner's alone), each a coupon (a percent or an amount off, once or
for 1 to 36 months, its name the code) with a promotion code of the owner's words, which may end
on a last day and be redeemed a most number of times; both carry the metadata
`oneprofile_promotion`, and only those are listed, ended or redeemed. Pro's and Business's
Checkout take them themselves (`allow_promotion_codes`), so Stripe takes a code off the
subscription as its coupon says and counts it. OneProfile Run's runs are charged by the backend,
one PaymentIntent a run, which no coupon applies to, so a Run account redeems a code in the app
(the Account card's **Have a promo code?**, `POST /promotions/redeem`): the code is read from
Stripe then, and the account keeps it (`PROMOTION#`) as it was. Each run's charge takes it off
(`runPrice`, `backend/src/lib/promotions.ts`): once, the next charged run (the run's record marks
it used in the same transaction, and gives it back where the run's money is); repeating, every
run until its months from the redemption are over. A code's most counts Stripe's redemptions and
the Run accounts' (`PROMO#` count, its condition) together; the one that reaches it ends the code
in Stripe, so no checkout takes it after. One at a time on Run, each once an account.

**Referrals**: every account has a referral code, made at its first `GET /me` with the terms
accepted (8 of `ABCDEFGHJKMNPQRSTUVWXYZ23456789`, with no 0, 1, I, L or O to misread, its
`REFERRALCODE#` item naming the account), and a link to give (`billing/refer.html?code=<code>` on
the downloads distribution, published by `scripts/billing-pages.mjs`, which says the code to
enter and links the latest installers: an installer can't carry the code, so the new account types
it). A new account enters it at sign-up (the form's **Referral code (optional)**, sent once its
terms are accepted) or from the Account card's **Have a referral code?**, before it chooses a plan
(`POST /referrals/claim`). Its first payment that is kept credits the friend $50 (`referralPaid`,
`backend/src/lib/referrals.ts`): a Pro or Business invoice paid with money (the webhook's
`invoice.paid`), or a Run run whose first site started (`POST /runs/{runId}/begin`): a run refunded
because it never began is no payment, or a referral would cost nothing. A refusal of oneself is
checked twice: when the code is entered (the two accounts' computers: each `GET /me` records its
computer's key on the account, `computers`, as a trial's is keyed), and when the payment comes,
the computers again and the cards (Stripe's fingerprints of each customer's saved cards, which are
the same for the same card on any customer): either in common, `REFUSED`. One credit a referred
account (its `REFERRED` item settles once), recorded on the friend's `CREDITS`. Should crediting
fail after the payment was marked (Stripe not answering), the hourly sweep settles it
(`OWEDREFERRALS`).

**Credits** are the backend's, never cash. A Run charge takes them after the code, before it is
made, never below $0.50 (the run's record takes them in its own transaction, and gives them back
where its money is). A Pro or Business invoice gets them through Stripe's customer balance:
`invoice.created` (a renewal's draft, which Stripe finalizes an hour on, after the webhook answered)
takes as many as its total (`CREDITUSE#`, once an invoice) and puts them on the customer's balance
(a negative balance transaction, made once, its metadata naming the invoice), which the invoice
takes as it is finalized. A subscription's first invoice, finalized at its checkout, gets none:
credits come off the next. The Account card shows the referral link with **Copy link**, and what
the account's referrals earned and has left.

| | Where |
| --- | --- |
| Owner's codes | `POST`, `GET /admin/promotions`, `POST /admin/promotions/{promotionId}/end` (`infra/lib/rewards.ts`) |
| A Run account's code | `POST /promotions/redeem`; taken off in `POST /runs` |
| A friend's code | `POST /referrals/claim`; credited in `POST /runs/{runId}/begin`, the webhook's `invoice.paid` and the sweep |
| Credits on an invoice | the webhook's `invoice.created`, a new event of the endpoint's (`npm run stripe -- setup` adds it) |

The terms (section 6) say what a code and a credit give; the privacy policy what is kept for them.
The version stays 2026-10, as no customer is billed in live mode yet.

### The phone companion, as built

The captain's ask (firstmate's brief, `data/pq-phone-app`): a phone companion, an installable web
app signed in with the same OneProfile account, paired with the user's computer, to see what it
runs, start a YOLO run or the scheduled run now, stop, answer what a run waits on, and see recent
results, with the profiles' values never on the phone and the backend relaying only what it can't
read. Notifications only for a YOLO run finished (the captain's change, inbox 001), and the start
screen's **Everything** as well as each section (YOLO Everything, #128).

- **The phone app** (`src/phone/`, built and published by `scripts/phone-app.mjs` to the
  downloads distribution's `/phone/`, its config from the stack's outputs): a page, its script and
  styles (named by their hash), a manifest and icons, so it installs to the home screen, and a
  service worker that keeps its files and shows its notifications. Its Content-Security-Policy
  loads only its own files and talks only to the API, Cognito's user pool API and the relay. It
  signs in as the desktop app does (SRP, `src/shared/cognito.ts` and `srp.ts`) with its own app
  client, as a remembered device of the account, an authenticator's code asked where the account
  has one; its refresh token, device secret and the pair's keys are kept in IndexedDB, encrypted
  with a key the browser can't export (`storage.ts`), and the access token in memory alone.
- **Pairing** (`src/shared/phoneCrypto.ts`): the computer's Phone card shows an 8-character code
  (40 random bits, Crockford base32) and a QR code of the phone app's address with it in the
  fragment, which never reaches a server. Each side makes an ECDH P-256 key; the code, stretched
  with PBKDF2 (300,000 rounds, salted with the offer's id), keys an HMAC each proves it with over
  both public keys, so a backend that swapped a key would fail the proof. The phone checks the
  computer's proof before it answers; the computer checks the phone's before it finishes. The
  pair's two keys (computer to phone, phone to computer) come from the shared secret and the
  code's key by HKDF-SHA256. An offer lasts 10 minutes, is the account's one, and is answered
  once; a computer has 5 phones at most, and a phone one computer (pairing again replaces it).
- **The relay** (`infra/lib/phones.ts`, `backend/src/lib/relay.ts`): each side connects to a
  WebSocket API with a ticket a route gave it (60 seconds, once, only its SHA-256 kept), listens,
  and sends a keepalive every 4 minutes. What a side says goes by HTTPS (`POST /phone/relay/send`,
  `POST /phone/app/send`), sealed with AES-256-GCM (its pair and direction the additional data),
  and is posted down the other side's connections at once, never kept; the backend also tells a
  side when the other connects or goes, and when the pair is undone. Each message carries its id
  and time: a side acts on one once, and only within 10 minutes of when it was sealed, and the
  computer keeps the ids it took with the pair, so the backend can't replay a command, even after
  the app restarts. `$connect` refuses a ticket whose account was deleted or whose computer was
  removed since it was given. A phone's token opens only its own pair (the pair names its
  sign-in's Cognito device); the computer's routes take the account's checks as `GET /backup`.
  Rate limits: 20 offers and 30 answers an hour, 120 tickets an hour a side, 240 messages a minute
  each way.
- **On the computer** (`src/main/phone/`): `remote.ts` keeps the pairs (encrypted with the OS key,
  `userData/phone/<userId>.bin`), connects while a phone is paired, and while a phone is watching
  sends it the app's state as it changes (`snapshot.ts`: what runs and how far, the sites running
  and their steps, what a run waits on, what it can start and for which profile, the scheduled
  run, the last YOLO run, the profile's recent outcomes and unanswered site questions, each with
  its values taken out, `redactReason`). A start from the phone is the desktop's own start, every
  rule of it checked (the plan's, the trial's, the session's, a run going on, the sites at once);
  **Remote control** off in the Phone card answers every command with that and tells the phone
  nothing else. What a run waits on: an emailed code is typed from the phone into the site's code
  box (a YOLO run's 45-second wait, or a site run's hand-off), a site question is answered and
  saved to the profile, and a step only the user can do says "needs you at the computer", with
  **Skip this site**.
- **Notifications** (`src/main/phone/webPush.ts`): "YOLO run finished" with its summary, sent by
  the computer straight to the phone's push service (Web Push, RFC 8291's encryption and RFC
  8292's VAPID, a key of each pair's own, only to the push services of Apple, Google, Mozilla and
  Microsoft), never through the backend. A phone turns them on and off itself.
- **Undone**: unpairing from either side deletes the pair and tells the other side at once; a
  computer removed from the account (`DELETE /devices/{installationId}`) has its pairs undone, its
  phones told and its relay connections closed, so it hears nothing more from them; the
  account's deletion deletes everything of it and closes its connections ("Your data, as built");
  the phone forgets its pair when told, and its sign-in and device too for a deleted account.

Proven on dev on 2026-10-18 ("What is deployed").

### Your data, as built

The captain's ask (firstmate's brief, `data/pq-data-rights`): "Self-serve account and data
deletion and export." The Account card has a **Your data** line, with **Download** and **Delete
account** (not on the owner's account).

**Download** (`GET /account/data`, `infra/lib/dataRights.ts`) saves, as a JSON file where the user
picks, everything the backend holds about the account: the user pool's sign-in (Cognito's
`AdminGetUser` and `AdminListDevices`), then every item of its two partitions (`USER#`, `RUNS#`)
and every item elsewhere that names it (its `SITEREQUESTS` requests, an `OWEDREFERRALS` and an
`OPENRUNS` item, the `AUDIT` records of its access changed, its `REFERRALCODE#` item, the
`TRIALCOMPUTER#` claims of its computers, its phone partitions (`PHONE#`, `PHONEUSE#`) with each relay
connection's lookup and each ticket to the relay not taken yet, and the problems it reported: their `REPORTS` index items,
signed in or sent signed out from one of its installations, its `REPORTLIMIT#account#` counts, its
`SITEOUTCOMELIMIT#` counts (the outcomes themselves name no account), and
each report whole from the reports bucket, up to 3 MB together), each kind under a name that says
what it is (`backend/src/lib/dataExport.ts`); and what isn't in it: the profiles, which never leave the
computer, the payments Stripe keeps, and the request logs.

**Delete account** asks for the password again, and whether this computer's profiles of the
account go too (checked; unchecked, they stay of no account, and the next account signed in here
gets them). The app proves the password with a sign-in of its own as this computer's remembered
device (`AuthService.confirmPassword`), whose tokens it never keeps, and asks `DELETE /account`
with that access token alone: the backend takes it only where its `auth_time` is within 5 minutes,
which a refresh keeps (checked on dev, 2026-10-17: a refreshed token's `iat` moves, its `auth_time`
doesn't). The backend, in this order, so a deletion that stops part way finishes when asked again
(`backend/src/handlers/accountDelete.ts`): settles each of its Run runs whose money is at stake
(`settleRun`, as the sweep does: refunded where charged); cancels its Stripe customer's
subscriptions still on (at once, nothing prorated or refunded) and deletes the customer, archiving
a Business account's own price; replaces its `ACCOUNT` item with the mark of the account deleted
(`deletedAt`, `signedOutAt`, `expiresAt` a day on, and until they are seen to, its referral code,
computers' keys and installations), which every route that reads the account refuses its tokens for
(`401 account_deleted`, `signedOutRefusal`); deletes every other item Download lists (a problem report's whole from the bucket before its
index item), but takes the account off each of its computers' trial claims, which stay, so a
computer still has one trial; deletes its backup; tells each of its computers' and phones'
connections to the phone relay the account is gone (`{"type":"ended"}`) and closes it, so a phone
app open on it forgets its pair and says so at once; and
deletes its user from the user pool (`AdminDeleteUser`, the one function granted it), which ends
every sign-in of it. The app then signs out, forgets its remembered device, and deletes or keeps
the profiles; another computer signed in to it is signed out at its next request.

Kept, and said on the screen: Stripe's records of the payments (Stripe keeps them, as the law
requires), and the computers' trial claims naming no account. The webhook writes nothing for a
deleted account (`accountFor`), a referral it made is refused when its friend's payment comes
(`referrer_deleted`), and the owner's dashboard leaves its mark out. Request logs keep its user id
for their retention, and the table's point-in-time recovery its items for up to 35 days (the
privacy policy, section 9).
