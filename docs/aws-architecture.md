# AWS architecture

Prequal Checker stays a desktop app: it fills forms on the customer's computer, from a profile
encrypted there. AWS decides who may use it: sign-in, trials, subscriptions and devices. This
page describes what runs in AWS, why, what it costs, and the plan from here. How to deploy it is
in [deployment.md](deployment.md).

Phase 1 is in place: the infrastructure (`infra/`) and the backend (`backend/`) with `GET /health`
and a protected `GET /me`. Phase 2 adds the app's API layer (`src/main/api/`); nothing in the
app is gated yet.

## Overview

```
Customer's computer                         AWS account (one stack per environment)
+-------------------------------+           +--------------------------------------------------+
| Prequal Checker (Electron)    |           |  API Gateway HTTP API  ---- JWT authorizer ----+ |
|                               |  HTTPS    |   GET /health (open)                           | |
|  main process                 | --------> |   GET /me     (Cognito access token)           | |
|   src/main/api/               |           |        |                                       v |
|    ApiClient, AuthService,    |           |        v                           Cognito user pool
|    SubscriptionService,       |           |  Lambda functions (Node.js 24, arm64)            |
|    DeviceService              |           |        |-----> DynamoDB table (accounts)         |
|                               |           |        |-----> Secrets Manager (later readers)   |
|  profile, SSN, license,       |           |        v                                         |
|  Gmail tokens, site results:  |           |  CloudWatch Logs, 5xx alarm -> SNS email         |
|  never leave the computer     |           +--------------------------------------------------+
+-------------------------------+
```

Later phases add a payment provider calling the API's webhook route, and S3 with CloudFront for
installers and updates (Phase 8, sketched below).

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
- **Plan definitions in code, not table items.** Starter (1 device) and Pro (2 devices) are a
  small catalog that changes rarely and must be identical in every environment. In code they are
  reviewed, tested and deployed with the logic that reads them, with no seeding step. The table
  keeps per-account entitlement overrides (a support grant of a third device, say).
- **No email in DynamoDB.** Cognito holds the email; the table is keyed by Cognito's user id
  (`sub`). One copy of the address, which Cognito keeps verified, rather than a second that can go
  stale.
- **Staging keeps its data as prod does** (retained, point-in-time recovery, deletion
  protection), so a change that would replace or delete the table or user pool fails there before
  it reaches prod. Dev is disposable.
- **Self sign-up is off** until the app can sign up (Phase 3). Until then an administrator makes
  accounts, so the user pool collects no stray sign-ups before launch.
- **The backend bundles itself** (`backend/build.mjs`, esbuild, as the app's own `build.mjs`
  does). The CDK app runs it at every synth, so a deploy never ships an older build than its
  sources.
- **TypeScript runs on Node directly** (type stripping, Node 22.18 and later) for the CDK app and
  the tests: no ts-node or tsx to install.
- **Self-contained folders.** `infra/` and `backend/` have their own `package.json`, lockfile and
  `tsconfig.json`. Nothing in them is bundled into the app, which still has no runtime
  dependencies.

## Resources

One CloudFormation stack per environment, `PrequalChecker-<env>`, with every name carrying the
environment (`prequal-checker-<env>...`) and every resource tagged `app=prequal-checker` and
`environment=<env>`. The account and region come from the deploy, never from code.

| Resource | Name | What it is for |
| --- | --- | --- |
| API Gateway HTTP API | `prequal-checker-<env>` | The app's API, `$default` stage, auto-deployed |
| JWT authorizer | `CognitoJwt` | Checks Cognito tokens (issuer, signature, expiry, app client) on every route but `/health` |
| Lambda function | `prequal-checker-<env>-health` | `GET /health`: `{"status":"ok","environment":...,"version":...}` |
| Lambda function | `prequal-checker-<env>-me` | `GET /me`: the signed-in caller's user id |
| IAM role (one a function) | generated | Each function may write its own log group, nothing else |
| Cognito user pool | `prequal-checker-<env>` | Customers' accounts: email sign-in, verified email, 12-character passwords with all four character kinds, optional TOTP MFA, Essentials plan |
| Cognito app client | `prequal-checker-<env>-desktop` | The desktop app: public (no secret), SRP sign-in, refresh tokens 30 days, access and ID tokens 1 hour, token revocation, no user-existence errors, OAuth off until Phase 3 |
| DynamoDB table | `prequal-checker-<env>` | Accounts, trials, subscriptions, devices (below) |
| Secrets Manager secret | generated | The payment provider's webhook signing secret: a random placeholder until a provider is chosen; no function reads it yet |
| CloudWatch log groups | `/aws/lambda/prequal-checker-<env>-<function>`, `/aws/apigateway/prequal-checker-<env>` | Function logs (JSON) and API access logs |
| CloudWatch alarm | `prequal-checker-<env>-api-5xx` | 5 or more server errors in 5 minutes (staging, prod) |
| SNS topic | `prequal-checker-<env>-alarms` | Where the alarm goes; an email subscription with `PQ_ALARM_EMAIL` (staging, prod) |

There is no VPC, NAT gateway, EC2, RDS, EKS or ECS: nothing that bills by the hour.

### How the environments differ

| | dev | staging | prod |
| --- | --- | --- | --- |
| Table, user pool, secret on stack deletion | deleted | retained | retained |
| Table point-in-time recovery (35 days) | off | on | on |
| Table and user pool deletion protection | off | on | on |
| Stack termination protection | off | on | on |
| Log retention | 1 week | 1 month | 3 months |
| API throttle (requests/s, burst) | 5, 10 | 5, 10 | 20, 40 |
| 5xx alarm | none | yes | yes |
| Account and region | may come from the CLI's profile | must be named | must be named |

All three can share one AWS account (the business account 640721114458): their names never
collide. A separate account for prod is the stronger isolation (a dev mistake can't touch prod
data); see the decisions in [deployment.md](deployment.md).

### Logs

The functions log JSON through Lambda's JSON log format: one line a request with its route,
status, time and API request id, and errors. Never a request's body or headers: the logger
takes only plain fields, and a field named for a credential (token, authorization, password,
secret, cookie, body, SSN, license) is written as `[redacted]` (`backend/src/lib/log.ts`).

The API's access log has a line a request: request id, time, route, status, latency, response
length, source IP, user agent, the caller's user id and any authorizer or integration error. No
header, token or body.

## DynamoDB design

One on-demand table, keyed `PK` and `SK`, with one overloaded global secondary index `GSI1`
(`GSI1PK`, `GSI1SK`) and time to live on `expiresAt`. One table because every authorization
question is about one account, and a single query on the account's partition answers it.

| Entity | PK | SK | GSI1PK | GSI1SK | Attributes |
| --- | --- | --- | --- | --- | --- |
| User (the account) | `USER#<sub>` | `ACCOUNT` | `CUSTOMER#<provider>#<customerId>` once a customer exists | `USER#<sub>` | `createdAt`, `plan`, `activeDevices` (a counter), `disabledAt`, `disabledReason`, `providerCustomerId` |
| Trial | `USER#<sub>` | `TRIAL` | | | `plan`, `startedAt`, `endsAt`, `installationId` it started on |
| Subscription | `USER#<sub>` | `SUBSCRIPTION` | | | `provider`, `providerSubscriptionId`, `status`, `plan`, `currentPeriodEnd`, `cancelAtPeriodEnd`, `lastEventAt` |
| Entitlements (per account) | `USER#<sub>` | `ENTITLEMENTS` | | | Overrides of the plan's: `maxDevices`, `features`, `grantedBy`, `reason` |
| Device | `USER#<sub>` | `DEVICE#<installationId>` | `INSTALLATION#<installationId>` | `USER#<sub>` | `platform`, `appVersion`, `label`, `registeredAt`, `lastSeenAt` |
| Webhook event | `WEBHOOK#<provider>#<eventId>` | `EVENT` | | | `receivedAt`, `expiresAt` (30 days) |

`<sub>` is the Cognito user id. Plan definitions (Starter: 1 device; Pro: 2) are in the
backend's code, as said above.

Access patterns:

1. **Everything about an account, to authorize a request** (`GET /me`, a device check): one
   `Query` on `PK = USER#<sub>`. It returns the account, trial, subscription, entitlements and
   devices together.
2. **A start of the trial, once per account**: `PutItem` of `TRIAL` with
   `attribute_not_exists(PK)`, with the server's clock for `startedAt` and `endsAt`. A second
   attempt fails, so no client can restart its trial.
3. **Registering a device within the plan's limit**: `TransactWriteItems` putting the `DEVICE#`
   item (`attribute_not_exists`) and adding 1 to the account's `activeDevices` on condition that
   it is below the limit. Counting with a query and then writing would let two installations
   registering at once both pass.
4. **Removing a device**: the same transaction in reverse (delete the item, subtract 1).
5. **Which account an installation is registered to** (support; a second trial from the same
   installation): `Query` on `GSI1` with `GSI1PK = INSTALLATION#<id>`.
6. **A payment webhook's account**: the provider's checkout carries our user id (Stripe's
   `client_reference_id`, Paddle's and Lemon Squeezy's custom data); as a fallback, `Query` on
   `GSI1` with `GSI1PK = CUSTOMER#<provider>#<customerId>`.
7. **Ignoring a webhook's retries**: `PutItem` of `WEBHOOK#...` with `attribute_not_exists`;
   the item expires after 30 days. Events older than the subscription's `lastEventAt` are
   ignored, so out-of-order deliveries can't move it back.

No access pattern scans the table. Reports over all accounts (at about 100 customers) can scan
it from an administrator's machine or export it with point-in-time recovery.

### Account states

The state is worked out by the backend at each request, from the items above and the server's
clock; nothing trusts the app's clock or the app's view of its own state, and nothing needs a
scheduled job to expire trials.

| State | When | May use the app |
| --- | --- | --- |
| `TRIAL` | A trial whose `endsAt` is still ahead, and no paid subscription | yes |
| `ACTIVE` | The provider says the subscription is paid | yes |
| `PAST_DUE` | A renewal payment failed and the provider is retrying | yes, for a grace period (a decision below) |
| `CANCELLED` | Cancelled, with the paid period not over | yes, until `currentPeriodEnd` |
| `EXPIRED` | The trial or the paid period is over | no |
| `DISABLED` | An administrator turned the account off (abuse, a chargeback) | no |

`DISABLED` wins over everything, then the subscription, then the trial.

## Signing in (Phase 3)

The recommendation: **Cognito's managed login page in the system browser, with the authorization
code flow and PKCE, returning to a loopback address** (RFC 8252, OAuth for native apps). It is how
the app already connects Gmail (`src/main/gmail/gmail.ts`: the system browser, a `127.0.0.1`
loopback and PKCE), so the code and the user's experience are familiar.

| | Managed login + code flow + PKCE (recommended) | SRP sign-in inside the app |
| --- | --- | --- |
| Where the password is typed | Cognito's page, in the browser; the app never sees it | The app's own form |
| Sign-up, email verification, forgotten password, MFA | Cognito's pages, nothing to build | Each a screen and a Cognito challenge the app must handle |
| Adding Google sign-in, passkeys or email codes later | A user pool setting | New app code for each |
| Code in the app | A loopback listener and a token exchange, as for Gmail | The SRP protocol's big-number math, by hand (the app has no dependencies) |
| Experience | Leaves the app for the browser, then comes back | Stays in the app |
| Cognito setup | A domain (a prefix such as `prequal-checker-prod`, or a custom one) and fixed callback URLs | None more |

Cognito matches callback URLs exactly, port included, and allows plain `http` only for
`localhost`. So the app listens on a fixed loopback port (with one or two registered spares in
case it is taken), not a random one as Gmail allows. Confirm the exact port rules when Phase 3
turns OAuth on.

Either way the app stores the refresh token in its main process, encrypted with the OS key
(`safeStorage`, as it stores Gmail's), sends only the access token to the API, and the renderer
never sees a token.

## Security model

The desktop app is untrusted: a customer can read, change or rebuild it. So:

- **The backend decides.** Every protected route checks the Cognito token (API Gateway's
  authorizer) and reads the account from DynamoDB. What the app shows about the account is a
  display of the backend's answer, not a decision.
- **The app holds no secret.** It has the API's URL, the user pool id and the app client id,
  which are public identifiers; the app client has no secret. No AWS credentials, payment keys
  or signing keys are in the app or the repository.
- **Backend secrets are in Secrets Manager**, read at run time by the one function that needs
  each, granted that secret alone. Today none reads the webhook secret.
- **Least privilege.** Each function has its own role. Today each may only write its own logs.
- **Trial and subscription time is the server's**, as above.
- **Devices are an installation id**, a random UUID the app makes once (`userData/installation.json`).
  No hardware fingerprinting. Deleting it makes a new device, which counts against the plan's
  limit until the old one is removed from the account.
- **Data is protected in staging and prod**: retained on stack deletion, deletion protection,
  point-in-time recovery for the table, termination protection for the stack.

### What stays on the computer, and why

The customer's profile (name, date of birth, Social Security number, address, income, driver's
license), the saved site passwords, the Gmail OAuth client and tokens, the site ledger and
results, health checks and run logs all stay on the customer's computer, encrypted with the OS
key as today. The backend never receives them, and the API has no route that takes them.

The app fills forms locally in its own browser, so the backend has no use for them, and keeping
them off it means a breach of the backend exposes only an email address and account metadata,
never anything that could open credit in someone's name. It also keeps the backend out of the
scope of most financial-privacy obligations.

What the backend holds: in Cognito, the email address, a password verifier and any MFA secret;
in DynamoDB, the Cognito user id, trial and subscription state, plan, the payment provider's
customer and subscription ids, and each device's installation id, platform, app version and
dates; in CloudWatch, request metadata including source IP addresses and user ids, for as long
as the retention above.

### Changes that would destroy data: run `cdk diff` first

CloudFormation replaces some resources when certain properties change, and a replacement of the
user pool or table is a new, empty one. Before every staging or prod deploy, read `npm run diff`
for `replace` (docs/deployment.md). In particular, never change after launch:

- the user pool's sign-in alias (email), its required attributes, or a custom attribute's
  definition: Cognito replaces the user pool, and users' passwords can't be exported, so every
  customer would have to reset theirs;
- the table's name, keys or key types: the replacement fails, as the table is named, and the
  data stays;
- the table's or user pool's logical id (renaming the construct in `infra/lib/backendStack.ts`).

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
| Secrets Manager ($0.40 a secret, one an environment) | $1.20 |
| CloudWatch Logs (a few MB) and 2 alarms ($0.10 each, 10 free) | under $0.30 |
| SNS email | $0 |
| CDK bootstrap bucket (asset zips) | under $0.05 |
| **All three environments** | **about $2** |

Later phases add Amazon SES for Cognito's email (about $0.10 a 1,000 emails), a domain and
hosted zone (about $1.50 a month), a KMS signing key ($1 a month) and CloudFront and S3 for
installers (within CloudFront's free 1 TB a month): about $5 a month in all, inside the $5 to $20
target. The only costs that grow with abuse are API requests and Lambda, which the API's
throttle bounds (prod's 20 requests a second, all month, would cost about $60, a level the
logs would show long before).

## The plan from here

### Phase 3: signing in

- Turn on the app client's OAuth code flow with PKCE and the loopback callback URLs, give the
  user pool a domain, and turn self sign-up on.
- Send Cognito's email through Amazon SES in prod (Cognito's own email is limited to 50 a day),
  from a verified domain.
- Implement `AuthService` (`src/main/api/authService.ts`): sign in through the browser, keep the
  refresh token encrypted, refresh the access token, sign out (revoking the refresh token).
- An account card in the sidebar, in the app's style: signed in as, sign out.

### Phase 4: accounts, trials and plans

- The DynamoDB access layer (`backend/src/`), the plan catalog, the account-state rules above.
- The trial starts at the first sign-in, on the server's clock; one per account.
- `GET /me` returns the account's state and entitlements; `SubscriptionService` shows them.
- An administrator's script to disable an account and to grant an entitlement.

### Phase 5: devices

- `POST /devices` registers the installation (within the plan's limit, as above),
  `GET /devices` lists them, `DELETE /devices/{id}` removes one.
- The app registers at sign-in, shows its devices, and lets the customer remove one.
- Command-line, `--isolated` and spool runs share the app's installation id and session.

### Phase 6: payments

- A `PaymentProvider` interface in the backend (create a checkout, open the customer portal,
  verify and parse a webhook), with one implementation for the chosen provider (Stripe, Paddle or
  Lemon Squeezy). Paddle and Lemon Squeezy are merchants of record (they register for, collect
  and file sales tax and VAT); Stripe's fees are lower but those obligations stay yours.
- `POST /billing/checkout`, `POST /billing/portal` and `POST /webhooks/<provider>` (open, as the
  provider calls it, but every request's signature is checked against the secret, and events are
  deduplicated as above). The webhook function is the only one granted the secret.

### Phase 7: what the backend protects

A client-side check can always be patched out, so what deserves protecting is what the
subscription gives that a copied app can't have:

- **The site catalog.** The app's value is its 690 site adapters, and sites change every week
  (this repository's history is mostly keeping them working). Today they are bundled into the
  app; the app can already load a sites bundle built elsewhere (`src/main/siteBundles.ts`). The
  backend would serve the current catalog to authorized devices only, signed by a key held in AWS
  KMS (or by the release pipeline), with the app checking the signature against a public key it
  ships with before loading it. A copied or patched app keeps the catalog it had, which goes stale
  within weeks. Code the app runs must never load unsigned.
- **Site health.** Which sites changed or show bot checks, gathered from health checks: a feed
  for authorized devices.
- **The authorization itself.** The app asks the backend at start and every few hours whether
  this device may run, and holds a short grace period offline (a decision below).

What should **not** move to the server: anything that needs the profile, such as answering a
site's questions or filling its forms, as that would send the profile off the computer.

### Phase 8: distribution and updates

- An S3 bucket (private, versioned) behind CloudFront (origin access control, HTTPS only) for
  installers and the update feed (`latest.yml`, as electron-updater reads), with
  `electron-updater` in the app checking it.
- Code signing: a Windows Authenticode certificate (an EV or Azure Trusted Signing certificate
  avoids SmartScreen warnings) and, for a macOS build, Apple notarization. The signing keys stay
  in the release pipeline's secret store, never in the repository.
- A GitHub Actions release workflow (deployment.md) that builds, signs and uploads on a tag, so
  a release never needs anyone's laptop.
