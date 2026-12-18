# Deploying the backend

How to set up a computer to deploy the backend, deploy each environment, check it, roll it back,
publish a release of the app (section 12), the terms of service and privacy policy, the notice and the site (section 13),
administer accounts (section 14), deploy from GitHub Actions (section 15), publish the site
catalog (section 16), and release staging and prod (section 17, the launch checklist). What is
deployed, and why, is in [aws-architecture.md](aws-architecture.md).

Everything here is in the repository: the infrastructure (`infra/`, an AWS CDK app), the Lambda
code (`backend/`) and this page. The deployed state lives in AWS (CloudFormation stacks, the
data in DynamoDB and Cognito, secrets in Secrets Manager), so a new laptop needs only the
repository and AWS access.

The examples use the business account `976033325938` and the region `us-east-1`; the account id
appears nowhere in the code. Replace both if you deploy elsewhere.

## 1. Install the tools

- **Node.js 22.18 or later** (24 LTS recommended) with npm: <https://nodejs.org/>. The CDK app
  and the tests run TypeScript on Node directly.
- **Git**.
- **AWS CLI v2**: <https://docs.aws.amazon.com/cli/latest/userguide/getting-started-install.html>.

The AWS CDK CLI is a development dependency of `infra/` (`npx cdk`), so there is nothing else
to install globally.

## 2. Get the code

```sh
git clone https://github.com/toniojbusiness/prequal-checker.git
cd prequal-checker
npm ci                 # the desktop app
npm ci --prefix backend
npm ci --prefix infra
```

Check that everything builds and passes before deploying:

```sh
npm --prefix backend run typecheck && npm --prefix backend test
npm --prefix infra run build && npm --prefix infra test
```

## 3. Get AWS credentials (IAM Identity Center)

Use IAM Identity Center, not access keys: its sign-ins expire on their own, and nothing secret is
left on the laptop.

Once, in the AWS console of account 976033325938, signed in as an administrator:

1. Open **IAM Identity Center** and choose **Enable** (in the region you deploy to).
2. **Users > Add user**: yourself, with your email. Accept the invitation email and set up MFA.
3. **Permission sets > Create permission set**: the predefined **AdministratorAccess** (CDK
   deploys create IAM roles). A narrower set can replace it once deploys run from GitHub Actions
   (section 15).
4. **AWS accounts**: select 976033325938, **Assign users or groups**, choose yourself and the
   permission set.
5. Note the **AWS access portal URL** on the Identity Center dashboard.

On each laptop:

```sh
aws configure sso --profile prequal-main
# SSO session name: prequal-main
# SSO start URL: the access portal URL
# SSO region: the region Identity Center is in
# then pick account 976033325938, the AdministratorAccess role, and us-east-1 as the default region
aws sso login --profile prequal-main
aws sts get-caller-identity --profile prequal-main   # shows account 976033325938
```

`aws sso login --profile prequal-main` again when the session expires. Never create access keys for
the account's root user.

## 4. Bootstrap the CDK (once per account and region)

```sh
cd infra
npx cdk bootstrap aws://976033325938/us-east-1 --profile prequal-main
```

It creates the `CDKToolkit` stack: an S3 bucket for the functions' code, an (unused) ECR
repository and the roles CDK deploys through. It costs a few cents a month.

## 5. Deploy an environment

(Dev, staging and prod are deployed: see "Deployed so far" at the end.) Once an environment is deployed, GitHub
Actions deploys it (section 15): dev on each push to master, staging and prod when run by hand.
A laptop deploys an environment's first time, and a change GitHub Actions refuses (one that
replaces or removes its data).

From `infra/`. Each deploy bundles the backend afresh (`backend/build.mjs`), shows the IAM and
security changes for approval, writes the stack's outputs to `infra/cdk-outputs/<env>.json` (not
committed), and from them the environment's entry in `config/backend.json`, which points the app
at it (section 7). Commit `config/backend.json` after an environment's first deploy.

**dev** may take the account and region from the profile:

```sh
export AWS_PROFILE=prequal-main
npm run deploy:dev
```

**staging** and **prod** must name their account and region, so that a deploy with the wrong
credentials at hand fails rather than lands in another account:

```sh
export AWS_PROFILE=prequal-main CDK_DEPLOY_ACCOUNT=976033325938 CDK_DEPLOY_REGION=us-east-1
npm run diff -- -c env=prod              # read it first, see below
npm run deploy:prod
```

(`-c account=... -c region=...` on a `npx cdk` command line do the same as the variables.)

Every environment's API 5xx alarm is emailed to `toniojbusiness@gmail.com` (`ALARM_EMAIL` in
`infra/lib/environments.ts`): its first deploy subscribes the address, and AWS emails it once to
confirm (section 17, step 2).

**Read the diff before every staging and prod deploy.** Look for `[-]` (deleted) and
`replace` on the user pool (`UserPool`), its app client, the table (`Table`), the secrets or the
downloads bucket (`DownloadsBucket`, which customers' apps update from).
A replaced user pool is a new, empty one, and passwords can't be moved: stop and ask before
deploying any change that replaces it (aws-architecture.md, "Changes that would destroy data").

A first deploy takes a few minutes. Its outputs:

| Output | What it is |
| --- | --- |
| `ApiUrl` | The API's base URL |
| `UserPoolId`, `UserPoolClientId`, `Region` | What the app signs in with (Phase 3): public, not secrets |
| `PhoneClientId`, `RelayUrl` | The phone app's Cognito app client and the phone relay's WebSocket address (aws-architecture.md, "The phone companion, as built"): `npm run phone-app` builds the app with them, and they aren't in `config/backend.json` (the desktop app asks the backend for the relay's address with each ticket) |
| `TableName` | The DynamoDB table |
| `PaymentWebhookSecretArn` | The secret Stripe's webhook signing secret goes in (section 9) |
| `StripeSecretKeyName` | Where in Secrets Manager the owner puts the environment's Stripe key (section 9) |
| `DownloadsUrl` | Where the installers and update feeds are downloaded from: the CloudFront distribution's own domain (in `config/backend.json`) |
| `DownloadsBucketName` | The bucket a release uploads them to (section 12) |
| `CatalogBucketName`, `CatalogKeyArn` | The site catalog's bucket and its signing key (section 16); the key's public key goes in `config/backend.json` |
| `CatalogPublisherRoleArn` | The role GitHub Actions signs and uploads the catalog with (section 16) |
| `ReportsBucketName` | The bucket customers' problem reports are kept in, 90 days each: the Admin view's Reports panel reads them |
| `BackupBucketName` | The bucket of the accounts' backups, each sealed on its computer (aws-architecture.md, "Backups, as built"); the admin script's `backup` reads it (section 14) |
| `DeployerRoleArn` | The role GitHub Actions deploys the stack with (section 15) |
| `Environment` | dev, staging or prod |

## 6. Check it

```sh
curl https://<ApiUrl>/health
# {"status":"ok","environment":"dev","version":"0.1.0"}
curl -i https://<ApiUrl>/me
# HTTP/2 401 ... {"message":"Unauthorized"}: the authorizer turns away a request without a token
curl -i -X POST https://<ApiUrl>/terms
# HTTP/2 401, the same
```

Signing in is checked from the app (`npm start`): **Create account** on the sign-in screen, which
signs in at once (no code is emailed: the pre sign-up trigger checks the address, section 10). A
test account is deleted after with `aws cognito-idp admin-delete-user --user-pool-id <UserPoolId> --username <email>`.

The functions' logs are in CloudWatch, `/aws/lambda/prequal-checker-<env>-preSignUp`, `-postConfirmation`, `-health`, `-me`, `-terms`,
`-devicesRegister`, `-devicesList`, `-devicesRemove`, `-sessionsLease`, `-sessionsRelease`, `-profilesClaim`, `-sites`,
`-runsStart`, `-billingCheckout`, `-billingPortal`, `-stripeWebhook`, `-adminTestersCreate`, `-adminTestersList` and
`-adminTestersCancel`;
the API's access logs in `/aws/apigateway/prequal-checker-<env>`. A Logs Insights query for the
last day's server errors:

```
fields @timestamp, route, status, integrationStatus, userId
| filter status like /^5/
| sort @timestamp desc
```

## 7. Point the app at a backend

The app talks to the environment it was built for: `PQ_ENV` when `build.mjs` runs, dev by default,
and that environment's entry in `config/backend.json`. Only that entry goes into the app.

```sh
npm start                          # the app, built for dev
PQ_ENV=staging npm start           # built for staging
PQ_ENV=prod npm run release        # a release, for customers: prod's entry alone (section 12)
```

(In Windows PowerShell: `$env:PQ_ENV = "prod"; npm run release`.) `npm run dist:win` builds the
Windows installer and zip for trying on a PC (build the installer on the PC: windows.md); only a
release's build checks for updates.

`PQ_BUILD` picks which app is built (aws-architecture.md, "Phase 6, as built"): `internal`, the
default, carries every site of `src/main/sites/`, for the owner's own runs, the spool runners and
the workers adding sites (`npm start`, `npm run dist:win` and every command of adding-a-site.md
build it); `customer` carries none, and loads its sites from the environment's signed catalog
(section 16) once a customer signs in on one of their computers. `npm run release` always builds
customer. To try a customer build from the checkout: `PQ_BUILD=customer node build.mjs && npx
electron .` (it needs the environment's catalog published, and an account and computer it may use).

An environment whose entry is `null` (not deployed yet) leaves the app without a backend, which
it doesn't need yet: it works as it always has.

`config/backend.json` is written, never edited by hand: `npm run deploy:<env>` writes the
environment's entry after each deploy.

It is committed. The app's build reads it, so a fresh clone, a new laptop or a CI release must
build the same app from the same commit without asking AWS anything. Nothing in it is secret: the
API URL, user pool id and app client id are public identifiers that every copy of the app carries
(the app client has no secret), and so is the catalog key's public key (`catalogPublicKey`), which
`app-config` reads from KMS with the deployer's credentials (no output can carry it); what does
need protecting (AWS credentials, the webhook secret, the catalog key's private key, which never
leaves KMS) is never in it. To write it again from the last deploy's outputs, run
`npm run app-config -- <env>` in `infra/`; on a laptop with no `cdk-outputs/`, `npm run deploy:<env>`
with no changes writes them again. The entry only changes when an environment's stack is made
anew.

## 8. Scripts

| Where | Script | What it does |
| --- | --- | --- |
| `backend/` | `npm run build` | Bundles each handler in `src/handlers` to `dist/<name>/index.mjs` |
| `backend/` | `npm run typecheck` | Type-checks the handlers and tests |
| `backend/` | `npm test` | The handlers' unit tests, the bundles' and the admin script's |
| `backend/` | `npm run admin -- --env <env> <command>` | Administers accounts: shows, disables and enables one, grants overrides, changes a plan's limits, makes the owner's account, sets a test subscription (section 14) |
| `backend/` | `npm run stripe -- --env <env> setup` | Sets up the environment's Stripe account: products, prices, portal settings, the webhook endpoint and its secret (section 9) |
| `infra/` | `npm run build` | Type-checks the CDK app and tests |
| `infra/` | `npm test` | Synthesizes dev, staging and prod and checks their templates |
| `infra/` | `npm run synth -- -c env=<env>` | Writes an environment's CloudFormation template to `cdk.out/` (staging and prod need the account and region, which may be placeholders for a synth) |
| `infra/` | `npm run diff -- -c env=<env>` | What a deploy would change |
| `infra/` | `npm run deploy:dev`, `deploy:staging`, `deploy:prod` | Deploys that environment |
| `infra/` | `npm run destroy:dev` | Empties dev's downloads, catalog and reports buckets, then deletes the dev stack and its data |
| `infra/` | `npm run app-config -- <env>` | Writes the environment's entry in `config/backend.json` from `cdk-outputs/<env>.json`, and the catalog key's public key from KMS |
| `infra/` | `node scripts/changeSet.ts check\|execute <env> <name>` | GitHub Actions' deploy: lists a change set, refusing one that replaces or removes the environment's data, and runs it (section 15) |
| root | `npm test` | The app's tests, the API layer's and the updater's included |
| root | `npm run release` | Builds the customer app's installers for `PQ_ENV`, refusing one with a site in it, and publishes them with the update feeds (section 12) |
| root | `npm run catalog` | Builds the site catalog, signs it with `PQ_ENV`'s key and publishes it, unless it is the one published (section 16) |
| root | `npm run legal` | Renders the terms of service and privacy policy and publishes them for `PQ_ENV` (section 13) |
| root | `npm run billing-pages` | Renders the pages Stripe's Checkout and portal come back to and publishes them for `PQ_ENV` (section 9) |
| root | `npm run site` | Renders the site (home, download and contact pages) and publishes it for `PQ_ENV` (section 13) |
| root | `npm run phone-app` | Builds the phone app for `PQ_ENV` from its stack's outputs and publishes it to the downloads distribution's `/phone/` (`-- --dry-run` builds it into `release/phone/` with placeholder endpoints and uploads nothing) |
| root | `npm run notice -- <env> ...` | Shows, publishes or clears the notice across the top of the app (section 13, "The notice") |

A synth needs no AWS credentials: `npm run synth` with no profile synthesizes dev as an
environment-agnostic template.

## 9. Stripe (Phase 8)

Each environment has its own Stripe account, or sandbox, and key: dev's is the owner's test-mode
sandbox. Nothing of Stripe's is in the repository or the app. The key lives in Secrets Manager
under `prequal-checker/<env>/stripe-secret-key` (the stack's `StripeSecretKeyName` output), which
only the billing functions and the webhook read, as they run; the webhook endpoint's signing
secret lives in the stack's `PaymentWebhookSecret`, which the webhook alone reads.

The plans in Stripe: **OneProfile Pro**, product `oneprofile-pro`, $199 a month (price lookup key
`oneprofile-pro-monthly-199`, paid ahead; its $59.95 price before, `oneprofile-pro-monthly`, is
archived by the setup, and the subscriptions on it stay there) or $699 a year (price lookup key
`oneprofile-pro-yearly-699`, paid ahead), and **OneProfile Run**, product
`oneprofile-run`, with no price: choosing Run saves a card (Checkout in setup mode), and `POST
/runs` charges each run $50 on it as it starts, one PaymentIntent a run, refunding a run that never started (`POST
/runs/{runId}/refund`, and the hourly sweep, `runsSweep`). Starter's product (`oneprofile-starter`)
and its price, and Run's old metered price (`oneprofile-run-per-run`) and its Billing Meter
(`oneprofile_run`), are archived by the setup, never deleted, as their subscriptions and invoices
refer to them. **OneProfile Business**, product `oneprofile-business`, has no price of its own
from the setup: each account the owner invites from the app's Admin view (`POST /admin/business`)
is given a monthly price of its own on it, at the amount agreed (lookup key
`oneprofile-business-<userId>`, its metadata naming the account), a new one each time its price
changes, the old archived. The setup makes and keeps the product, and leaves those prices as they
are. The Business functions read the environment's key as the billing functions do.

**Setting an environment up** (dev is set up), with the operator's own credentials, from `backend/`:

1. Put the account's secret key in Secrets Manager, without it passing through the shell's history.
   A restricted key (`rk_`) with write access to Customers (and their balance transactions, for
   referral credits), Payment Methods, PaymentIntents, SetupIntents, Refunds, Checkout Sessions,
   Customer portal, Prices, Products, Subscriptions, Coupons, Promotion Codes, Webhook Endpoints
   and Billing Meters (to turn the old one off), and read access to Invoices, does as well as the
   secret key (`sk_`):

   ```sh
   umask 077; read -rs KEY; printf %s "$KEY" > ~/stripe-key.txt; unset KEY
   aws secretsmanager create-secret --profile prequal-main --region us-east-1 --name prequal-checker/<env>/stripe-secret-key \
     --tags Key=app,Value=prequal-checker Key=env,Value=<env> --secret-string file://$HOME/stripe-key.txt
   rm ~/stripe-key.txt
   ```

2. Deploy the environment (section 5), so its routes and outputs exist.
3. Run the setup, a dry run first. It makes the products (Pro's, Run's and Business's) and Pro's monthly and yearly prices (by lookup key), archives
   Starter's and Run's old metered price, turns Run's old meter off, and in dev and staging
   cancels any subscription still on that price (nothing invoiced; in prod one stops the setup, to
   be moved by hand), makes the customer portal's settings (`manage`: the card, the invoices,
   Pro between its monthly and yearly prices, at once and invoiced then, cancelling Pro at the
   period's end; no move between the plans, so the app's Switch opens a checkout) and turns off
   the two of the plans before, and makes the webhook endpoint for the
   environment's API, its events `WEBHOOK_EVENTS` (with `invoice.created`, which puts referral
   credits on a renewal's draft: an environment set up before promo codes and referrals gets it
   at its next run; and `customer.discount.*`, which read a subscription again as its discount
   changes or ends: one set up before discounts were shown gets them at its next run), whose signing secret it puts in the stack's `PaymentWebhookSecret`. Run
   again, it changes only what differs; it is how Pro's price change is made too (a new price
   takes the lookup key, the old is archived; or, as $199 was, a new lookup key in
   `PRICE_LOOKUP_KEYS` and the one before in `RETIRED_PRICE_LOOKUP_KEYS`, whose prices are archived
   and whose subscriptions stay on them; email customers 30 days before, as the terms say).
   Run's price is `PLAN_PRICES_CENTS` in `backend/src/lib/payments.ts`, a deploy.

   ```sh
   export AWS_PROFILE=prequal-main
   npm run stripe -- --env <env> setup --dry-run
   npm run stripe -- --env <env> setup            # prod: add --yes
   ```

4. Publish the pages Checkout and the portal come back to, and the page referral links open
   (`billing/refer.html`), from the checkout's root: `PQ_ENV=<env> npm run billing-pages`
   (`-- --dry-run` renders them into `release/billing/`).
5. In the Stripe Dashboard: **Settings > Business > Public details** (the name and support
   details customers see), **Settings > Branding**, and **Settings > Billing > Subscriptions and
   emails**: send receipts and failed-payment emails, and for failed payments, retries (Smart
   Retries) and then cancelling the subscription. Leave **Stripe Tax** off unless the captain
   chooses it: the prices are made with no tax behavior, so it can be turned on later. Each
   Checkout turns **Managed Payments** (Stripe as the merchant of record) off, whatever the
   account's default, as the terms make Stripe the payment processor.

**Staging and prod at launch**: each with its own Stripe account or sandbox. Staging keeps a test
key. Prod starts with a test key (steps 1 to 5, then the end-to-end check below), then at launch
moves to its live key: put the live key in `prequal-checker/prod/stripe-secret-key`
(`aws secretsmanager put-secret-value`, as in step 1), and run
`npm run stripe -- --env prod setup --live --yes`, which makes live mode's products, prices,
portal settings and webhook endpoint (live and test mode keep their own) and puts the live
endpoint's secret in the stack's. The functions use the new key within 5 minutes. The script
refuses a live key for dev and staging, and for prod without `--live`.

**Rolling a key** (a key that leaked, or now and then): in the Dashboard, **Developers > API keys
> Roll key**, with the old one expiring in an hour or so; put the new one in the environment's
secret (`put-secret-value`, as in step 1). The functions read it within 5 minutes, before the old
one expires. For dev's: the same, in the test-mode sandbox.

**Rolling the webhook's signing secret**: `npm run stripe -- --env <env> setup --recreate-webhook`
makes a new endpoint, puts its secret in the stack's, then deletes the old endpoint. A deploy never
changes the stack's secret: its properties stay as they are, so CloudFormation never generates a
new value over Stripe's (a test holds them).

**Checking it** end to end in a test mode, with test cards (4242 4242 4242 4242 pays; 4000 0000
0000 0002 is declined; 4000 0025 0000 3155 asks for 3-D Secure when saved, and then pays
off-session; 4000 0027 6000 3184 asks for it on every payment; any future date and CVC) and
Stripe's test clocks for renewals: subscribe from the app's account card, and `GET /me` turns
`ACTIVE` once the webhook told the backend; the webhook's log
(`/aws/lambda/prequal-checker-<env>-stripeWebhook`) has a line an event, and refuses a request
without Stripe's signature with `400 signature_invalid`. Stripe's Dashboard (**Developers >
Webhooks**) shows each delivery and its answer, and can send one again. On Run, start a YOLO run:
`POST /runs`' log (`/aws/lambda/prequal-checker-<env>-runsStart`) says `run charged`, Stripe's
**Payments** shows a $50 payment, the run's first site starts (`runsBegin`'s log: `run
begun`), and the Account card says "1 run this month · $50 charged" (YOLO in another section
that day charges nothing: one pass). With a declined card the run doesn't start, and the card
says why with **Update card**; with a card that asks for 3-D Secure on every payment, **Confirm
payment** opens Stripe's page for the run, and the run started again goes on that payment. A
charged run whose first site never started is refunded by `runsSweep` a day after it started
(**Payments** shows the refund).

**Promo codes and referrals**: the owner makes a code in the Admin view's **Promotions** panel
(Stripe's Dashboard lists its coupon and promotion code); Pro's Checkout then
has **Add promotion code**, and a Run account's **Have a promo code?** on its Account card takes
it off its next run ("$40 charged" for 20% off). An account's referral link is on its Account
card (**Copy link**); a new account that enters its code at sign-up and pays credits the friend
$50 (`runsBegin`'s or the webhook's log: `referral credited`), which their next run takes off, or
their next renewal's invoice (the webhook's `credits put on an invoice`; Stripe's customer
**Balance** shows it).

## 10. Email: forgotten passwords and changed emails only

OneProfile emails two things, both codes Cognito sends itself with its own sender
(`COGNITO_DEFAULT`, from `no-reply@verificationemail.com`), in every environment: a forgotten
password's, and a changed email's, to the new address alone (the Account card's **Change email**:
it proves the address is the customer's; the old one gets nothing). There is nothing to set up: no
domain, no SES identity, no production access. Cognito's sender allows 50 emails a day a user pool,
plenty for those; past it, a reset or a change is refused for the day (the app says "Too many tries").

A reset signs out every computer on the account: the user pool's post confirmation trigger
(`postConfirmation`, `backend/src/handlers/postConfirmation.ts`) calls Cognito's
`AdminUserGlobalSignOut`, which revokes the account's refresh tokens, and writes the ACCOUNT item's
`signedOutAt`, so the backend refuses the access tokens the other computers still hold (`401
signed_out`; API Gateway's authorizer would take them until they expire). Each of them signs out at
its next request, within its session's 2-minute renewal, saying "Your OneProfile password was reset,
which signed out every computer on your account." The computer that reset it says so too. Its log
has `password reset: every computer signed out`; a failed call is logged as an error, never thrown
back to Cognito, as the password is changed whatever.

Nothing else is emailed:

- **Sign-up** sends no code. The user pool's pre sign-up trigger (`preSignUp`,
  `backend/src/handlers/preSignUp.ts`) checks the email's shape and that its domain takes email
  (its MX records, or with none its A or AAAA ones, and no "null MX"), then confirms the account
  and its email, and the app signs in at once. An address that fails is refused with why, and no
  account is made. Its log says only why (`sign-up refused`, with `reason`), never the address.
- **A new computer, and a takeover of the session from another**, need the account's password
  alone: signing in on the computer is the proof. The plan's computers, its 2 removals in 30 days
  and the one session at a time still hold (docs/api-contract.md).
- **A tester's invite** emails nothing: the owner's Admin panel shows the new account's temporary
  password once, to copy and hand on (section 14).

The account still has SES email identities from when device codes were emailed (dev's sender
`quietharbor@maxxspace.com`, and the owner's and testers' addresses verified in its sandbox). No
code uses them once every deployed environment runs this version. Then (and not before: an older
version deployed to staging still sends from that sender) delete them, as nothing else reads them:

```sh
aws sesv2 list-email-identities --profile prequal-main --region us-east-1 --query 'EmailIdentities[].IdentityName'
aws sesv2 delete-email-identity --email-identity <each one> --profile prequal-main --region us-east-1
```

## 11. Rolling back

- **A failed deploy** rolls itself back: CloudFormation returns every resource to what it was.
- **A deployed change that turns out wrong**: revert the commit and deploy again (or check out the
  last good commit and deploy it). Functions, routes and settings go back; data is untouched.
- **Data in the table**: point-in-time recovery restores any second of the last 35 days, into a
  new table:

  ```sh
  aws dynamodb restore-table-to-point-in-time --profile prequal-main \
    --source-table-name prequal-checker-prod --target-table-name prequal-checker-prod-restore \
    --restore-date-time 2026-10-13T12:00:00Z
  ```

  Then copy the items needed back into `prequal-checker-prod`, and delete the restored table.
- **The user pool** has no restore: it is protected by deletion protection and is retained if
  its stack goes. Keep a list of accounts now and then
  (`aws cognito-idp list-users --user-pool-id <UserPoolId>`): user ids and emails, not passwords.
- **A release that turns out wrong**: publish a fixed one with a higher version (section 12).
  Apps never go back to a lower version, and a version's files are never replaced. Until then,
  the bucket's versioning keeps the previous feed for 90 days: copying its previous version back
  (`aws s3api list-object-versions --bucket <DownloadsBucketName> --prefix releases/latest`, then
  `aws s3api copy-object` with that `VersionId`) stops apps that haven't updated from taking the bad one.
- **A site catalog that turns out wrong**: publish one from the last good commit
  (`git checkout <commit> && PQ_ENV=<env> npm run catalog -- --force`). It is a new version, built
  now, which signed-in apps take within 30 minutes. Copying an older `current.json` back would not
  do: an app refuses a catalog older than the one it has.
- **Tearing down**: `npm run destroy:dev` empties dev's downloads, catalog and reports buckets and deletes dev
  and its data; its catalog key is deleted 7 days later. Staging and prod refuse (termination
  protection), and even with it turned off their table, user pool, secret, buckets and catalog key
  stay.
  A stack re-created after that finds the table's name taken: `cdk import` the retained table
  rather than deleting it.

## 12. Publishing a release

A release is the app built for one environment and uploaded, with the update feeds the installed
apps check, to that environment's downloads bucket (aws-architecture.md, "Phase 7"). Customers
download from its CloudFront URL, and their installed apps update from it.

1. Raise `version` in `package.json` (semantic versioning: 1.0.1 for fixes, 1.1.0 for
   features), commit it, and tag the commit `v<version>`. The script refuses a version not
   higher than the one published, so a version's files are never replaced.
   Give the version its notes in `src/main/releaseNotes.ts`, newest first: a few short, plain
   lines for customers on what they will notice, nothing internal, and the day it is made (its
   `date`, corrected if prod gets it another day). The app shows them once, as **What's new**, on
   its first start after updating to that version (never on a fresh install), and again from the
   sidebar's footer or **Help > What's New in OneProfile**; **Version history** (What's new's See
   all updates, the footer, or **Help > Version History**) shows every version's. The script, and
   `npm test`, refuse a version without them, and `npm test` a version skipped. Each note is said
   in every language the app offers too, in `src/shared/locales/releaseNotes.ts`: `npm test`
   refuses a note without them (docs/translations.md).
2. Merge it to master, then **Actions > Release the app > Run workflow**: branch `master`, the
   environment, and its name typed again (`.github/workflows/release.yml`). With the
   environment's releaser role (section 15), it runs `npm run release` as below twice, each in a
   job of its own: `--platform win` on a Windows runner and `--platform mac` on a Mac runner (a job
   that fails is run again alone: **Re-run failed jobs**). Ask the captain before each staging and
   prod run. Or from a Mac, for the Mac's release (Windows' the same on a PC), with the deployer's
   credentials (section 3), from the checkout's root:

   ```sh
   export AWS_PROFILE=prequal-main
   npm ci
   PQ_ENV=prod npm run release -- --dry-run   # builds and checks, uploading nothing
   PQ_ENV=prod npm run release -- --skip-build
   ```

   It builds the customer app (`PQ_BUILD=customer`: no site in it; its sites come from the
   environment's signed catalog, section 16), and refuses to go on if the build holds a site
   recipe anyway: a sites bundle, a source map naming a site file, or a script with a site's start
   page in it, in `dist/` before it is packaged and in each packaged app's `app.asar` after, with
   `--skip-build` too. Its Electron is packaged with fuses set (`FUSES` in `scripts/release.mjs`),
   and each packaged app's checked, in each architecture: it can't be run as plain Node
   (`ELECTRON_RUN_AS_NODE`), given code through `NODE_OPTIONS` or a debugger through `--inspect`,
   and runs only the `app.asar` packaged with it, checked against its hash (in the Mac's
   `Info.plist`, which the signature covers, and in Windows' `OneProfile.exe`). The checkout's
   build, the tests' and `npm run dist:win`'s keep Electron's defaults. It builds the Windows installer (NSIS, x64) on Windows, or the Mac disk
   image and zip (universal: Apple Silicon and Intel) on a Mac, checks the feed names the version
   and each file's SHA-512, and signs the Mac's zip, which its app installs itself: a statement of
   the file (its name, size, SHA-512, version and environment, `src/main/updateSignature.ts`)
   signed with the environment's catalog key (`CatalogKeyArn`, as section 16 signs a catalog),
   checked with the app's own check against `config/backend.json`'s `catalogPublicKey` and
   written beside it as `<zip>.sig`. A key it can't use stops the release there, before anything
   is uploaded; `--dry-run` signs too, so it tells. Then it uploads to
   `s3://<DownloadsBucketName>/releases/`: the version's files and the signature first, then the
   latest-named copies, then the feeds, so an app never reads a feed naming a file not there yet. It ends by checking
   the files answer through CloudFront and printing the download links. `--platform mac` (a Mac's
   default) or `--platform win` (Windows' default) names the one to publish; each computer builds
   its own, as a Windows installer built elsewhere leaves an uninstaller that fails NSIS's
   integrity check (electron-builder #10258), which customers could neither uninstall the app with
   nor update past (windows.md). `--version 1.2.3` builds that version instead of
   `package.json`'s (for a run by hand; the Release the app workflow publishes `package.json`'s);
   a pre-release such as `1.2.8-test.1` (a trial in dev) goes on the same feed as any version.
   Before a release that changes the installer, run **Actions > Check the Windows installer**
   (`.github/workflows/windows-installer.yml`): it installs prod's version on a Windows runner and
   this one over it, open, closed and by its own update, with a fresh install and an uninstall,
   and one refusing to run as Node, with `NODE_OPTIONS` or under a debugger; a `cleaner` job runs
   the app's own Windows run-folder cleaner (PowerShell, not the old `ELECTRON_RUN_AS_NODE` path) on
   a Windows runner.
3. The links to give customers, which always hold the newest release:
   `<DownloadsUrl>/releases/OneProfile-latest-win-x64.exe` and
   `<DownloadsUrl>/releases/OneProfile-latest-mac-universal.dmg`. CloudFront serves the new
   ones within a minute. The download page (section 13, "The site") links them and shows
   the new version with them, with nothing to change.

Installed apps check on start (after 10 seconds) and every 4 hours. The update downloads in the
background and the sidebar shows **Restart to update** (it waits for a run going on to end;
quitting installs it too), on Windows and, from 1.2.8, on a Mac. A Mac's is the app's own
(`src/main/macUpdates.ts`), as Squirrel.Mac won't install an app without an Apple Developer ID: it
downloads the zip, checks its SHA-512 against the feed and its signature against the key the app
is built with, unpacks it with `ditto` and checks the app in it (its bundle id, version and
`codesign --verify`, and that OneProfile's own identity signed it: "The Mac's signing identity"
below), then on the restart or quit swaps it in place of the running copy (the old copy moved aside first,
and put back if the swap fails) and opens it. What the app downloads itself has no quarantine
flag, so Gatekeeper doesn't ask again. A Mac's copy that can't do that safely shows **A new
version is available** with **Download** and a line saying why: one run from the disk image or
from where macOS opened it in Downloads (App Translocation), one in a folder the account can't
change, and one whose download didn't check out; so does the Windows zip. Each step is in
`logs/updates.log`. Updates use no AWS credentials: the feed and installers are public files
behind CloudFront.

Turn updates off for a run with `PQ_UPDATES=0` or `--no-updates`. Command-line, `--isolated` and
spool runs, `--test-mode` and `npm start` never check; `PQ_UPDATES=1 npm start` checks from the
checkout (it reports the version in `package.json`). Each check is logged in `logs/updates.log`
in userData.

**What a customer sees with a build Apple and Microsoft don't know** (no Apple Developer ID and no
Windows code-signing certificate, the captain's decision), to put beside the download links:

- **Windows**: the browser may say the file "isn't commonly downloaded": choose **Keep**. Running
  it, SmartScreen shows "Windows protected your PC": click **More info**, then **Run anyway**.
  The installer puts OneProfile in the user's programs and the Start menu, with no administrator
  rights; updates install without asking again.
- **macOS**: opening OneProfile the first time says Apple could not verify it is free of
  malware: click **Done** (not Move to Trash), open **System Settings > Privacy & Security**,
  scroll to "OneProfile was blocked to protect your Mac", click **Open Anyway** and confirm with
  the Mac's password. It opens normally from then on. From 1.2.8, kept in Applications, it
  installs each new version itself, with no warning; a version before 1.2.8, or a copy run from
  the disk image, takes a new version dragged in by hand (the same steps once more). The first
  version with OneProfile Keychain (below) says, before its window opens, that macOS will ask
  once whether "OneProfile Keychain" may use "prequal-checker Safe Storage": enter the Mac's
  password and choose **Always Allow**. No later version asks again. A **Deny** leaves the steps to
  let it on that screen, with **Try again**; the item must never be deleted, as it holds the key
  to the saved profiles.

### The Mac's signing identity

Every Mac release is signed with OneProfile's own code-signing identity: a self-signed
certificate, CN `OneProfile`, SHA-1 `9fa2cd7fb9089190ab6376b3f7f61972226313b3`, valid until
2056-10-16 (`MAC_SIGNER` in `src/main/macSigning.ts`). It isn't an Apple Developer ID, so
Gatekeeper warns of a download as before. What it does:

- **The key to the saved data is read by OneProfile Keychain**, a small program in the app
  (`Contents/Helpers/OneProfile Keychain`, from `build/mac/keychain/keychain.c`), not by the app.
  The key stays where Electron's safeStorage made it, the keychain item "prequal-checker Safe
  Storage", and the app encrypts as safeStorage does (`src/main/keychain.ts`), so every profile,
  sign-in and ledger an earlier version saved opens. macOS lets a program read the item without
  asking only where it is on the item's list, and it knows a program with no Apple-issued Team ID
  by its cdhash, which every build of the app changes: that is why Always Allow lasted only until
  the next update (measured on 2026-10-17, and why a self-signed identity alone doesn't fix it).
  OneProfile Keychain is built once and committed, signed with the identity, and never changed:
  its cdhash is the same in every release (`KEYCHAIN_HELPER_CDHASHES`), so one Always Allow lasts.
  It gives the key to no program but OneProfile signed with the same certificate (the process that
  runs it, by its code signature), and is hardened, so nothing can be loaded into it. Nor can
  another program run the signed app as its own (its fuses, step 2 above): as plain Node, with
  `NODE_OPTIONS`, under `--inspect`, or with another `app.asar` in it. The app asks
  it silently first: where macOS would ask, the Keychain screen (`src/main/keychainScreen.ts`)
  says so before it does.
- **A Mac installs only an update signed with it**: its own updates check the new copy against
  `APP_REQUIREMENT`, from the first version signed with it (the ad-hoc versions before checked
  `codesign --verify` alone, which the signed one passes).
- **A release refuses a Mac app** not signed with it, or whose OneProfile Keychain has another
  cdhash (`checkMacApp` in `scripts/release.mjs`), before anything is uploaded: a different helper
  would have every user asked again.

**Where it is kept**: as each GitHub environment's secrets `MAC_SIGNING_P12` (the identity's
`.p12`, in base64) and `MAC_SIGNING_PASSWORD` (its password), which the Release the app workflow
puts in a keychain of the job's own; and a copy of both offline, with the captain (a password
manager). Never in the repository. Without it, the next release can't be signed so that installed
copies take it as an update (see Rotating). To set an environment's secrets, from the folder the
`.p12` is in:

```sh
base64 -i OneProfile-signing.p12 | tr -d '\n' | gh secret set MAC_SIGNING_P12 --env <env>
tr -d '\n' < p12-password.txt | gh secret set MAC_SIGNING_PASSWORD --env <env>
gh secret list --env <env>   # both, with their dates
```

**A Mac release from a laptop** (step 2) needs the identity in a keychain on the search list:
`security import OneProfile-signing.p12 -k ~/Library/Keychains/login.keychain-db -T /usr/bin/codesign`
(it asks for the `.p12`'s password). `security find-identity -p codesigning` then lists
`OneProfile (CSSMERR_TP_NOT_TRUSTED)`: macOS trusts no self-signed certificate, and codesign signs
with it all the same. electron-builder looks an identity up only among those macOS trusts, so
`package.json` names its ad-hoc `-`, and `scripts/release.mjs` signs with this one (`signMac`).

**How it was made** (once, on 2026-10-17):

```sh
cat > cert.cnf <<'EOF'
[req]
distinguished_name = dn
x509_extensions = ext
prompt = no
[dn]
CN = OneProfile
O = OneProfile
[ext]
basicConstraints = critical, CA:false
keyUsage = critical, digitalSignature
extendedKeyUsage = critical, codeSigning
subjectKeyIdentifier = hash
EOF
umask 077; openssl rand -base64 24 | tr -d '\n' > p12-password.txt
openssl req -x509 -newkey rsa:3072 -nodes -keyout key.pem -out cert.pem -days 10957 -config cert.cnf
openssl pkcs12 -export -legacy -inkey key.pem -in cert.pem -name OneProfile -out OneProfile-signing.p12 -passout file:p12-password.txt
rm key.pem
openssl x509 -in cert.pem -noout -fingerprint -sha1   # MAC_SIGNER, in lower case without colons
```

Then OneProfile Keychain was built and signed with it, the identity in a keychain on the search
list: `build/mac/keychain/build.sh <SHA-1>`, which prints its cdhash in each architecture, pinned
in `KEYCHAIN_HELPER_CDHASHES`, and the binary committed. Building it again with the same Xcode
gives the same cdhashes; another Xcode may not, and the release refuses a helper whose cdhash
isn't the pinned one. Change it only for a reason worth asking every Mac user once more (as the
first version with it did); then pin the new cdhashes.

**Rotating** (only if the private key leaks or is lost: the certificate lasts until 2056):

1. Make a new identity as above, and keep the old one.
2. Release a bridge version, still signed with the old one, whose `APP_REQUIREMENT` takes either
   certificate: `identifier "com.oneprofile.app" and (certificate leaf = H"<old>" or certificate
   leaf = H"<new>")`. Let it reach the Macs (each updates within 4 hours of opening).
3. Build OneProfile Keychain with the new identity, pin its cdhashes, put the new SHA-1 in
   `MAC_SIGNER` (and `APP_REQUIREMENT` on the new certificate alone), replace both secrets in every
   environment, and release. Each Mac asks once more, the Keychain screen saying so first.

A lost key leaves no bridge: the installed copies refuse the new release's update ("its app isn't
signed with OneProfile's identity" in `logs/updates.log`), so each customer downloads it by hand
once. Windows is signed with nothing of this.

## 13. Publishing the terms of service and privacy policy

The terms of service and privacy policy are written in Markdown, `legal/terms-of-service.md` and
`legal/privacy-policy.md`, with the pages' styles in `legal/page.css`. `npm run legal`
(`scripts/legal.mjs`) renders each to a standalone page (its CSS inlined, nothing loaded from
anywhere, light and dark) and uploads it to the environment's downloads bucket, where CloudFront
serves it at the address the app's sign-up links to:

- `<DownloadsUrl>/legal/terms-of-service.html`
- `<DownloadsUrl>/legal/privacy-policy.html`

and each version's copy at `<DownloadsUrl>/legal/<version>/terms-of-service.html` (and
`privacy-policy.html`), the record of what a version said. There is no website and no domain of
its own: these are files in the bucket, as the installers are.

```sh
export AWS_PROFILE=prequal-main
PQ_ENV=dev npm run legal -- --dry-run   # renders into release/legal/ to look at, touching no AWS
PQ_ENV=dev npm run legal                # publishes, then checks each page answers through CloudFront
```

It takes the deployer's credentials (or CI's), as the release does, and asks nothing, so a CI job
can run it. The pages are cached 5 minutes: a corrected page is out within that.

Each document starts with its front matter:

```
---
title: Terms of Service
version: 2026-10
effective: [EFFECTIVE DATE]
status: draft
---
```

Both documents share one `version`, a year and month: they are accepted together, and the version
is what the backend records with each acceptance. A draft may hold placeholders in capitals and
brackets, `[CONTACT EMAIL]`, which the pages show highlighted under a "Draft for review" note.
`status: final` refuses any placeholder left, and prod takes final documents only; dev and staging
take drafts, for review.

**A new version**, which every customer accepts again:

1. Edit both documents, and in both set `version` to the new year and month (say `2027-03`),
   `effective` to the date it takes effect, and `status: final`. Change the version in
   `test/legal.test.ts` with them, and run `npm test`.
2. Publish to staging and read the pages there, then to prod: `PQ_ENV=prod npm run legal`. The
   earlier version stays at its own address.
3. Then raise the backend's current terms version to the same value and deploy it (aws-architecture.md,
   "Phase 3, as built"). The pages go first, so no one is asked to accept a version they can't
   read yet.
4. At their next sign-in, customers see the newer version in `GET /me` and are asked to accept it;
   until they do, every route that does something answers `403 terms_required`. Each acceptance is
   recorded with its version and time.

The terms promise notice of a new version before it takes effect, by email or in the app (section
16 of the terms). The app's own acceptance screen is that notice: OneProfile emails customers
nothing but a forgotten password's code and a changed email's (section 10 above), so no email goes out before step 3. A new
price is a promise of its own: section 6 of the terms says customers are emailed 30 days before it.

A correction that changes no one's rights (a typo) can be published under the same version, and
is out within 5 minutes.

### The notice

From 1.2.8 the app shows the owner's notice: a slim line across the top of its window, over the
sign-in screen as over the app, with the text, as plain text, and a link opened in the browser when
it is clicked. Each person can dismiss it; a changed text or link shows again. It is one file,
`<DownloadsUrl>/notice.json`, which every copy of the app built for the environment reads with no
credentials at its start and every hour (src/main/notice.ts), so changing or removing it is an
upload: no release and no deploy.

```sh
export AWS_PROFILE=prequal-main
npm run notice -- prod                     # shows the one published
npm run notice -- prod "Questions or problems? Message me on Telegram: @keionlv (my Reddit, u/tonioreign, was banned)." --url https://t.me/keionlv
npm run notice -- prod --telegram          # publishes the Telegram contact: config/contact.json's handle and its link
npm run notice -- prod --clear             # removes it
```

**From GitHub, with no AWS credentials on a laptop:** the Actions tab's **Publish the notice**
(`.github/workflows/notice.yml`), run by hand from master. It runs the same script as the
environment's deployer role, which may put and delete the one file `notice.json` of the downloads
bucket and nothing else of it (infra/lib/github.ts). Its inputs:

| Input | What it does |
|---|---|
| `environment` | dev, staging or prod: whose apps show it |
| `text` | The notice's text. Empty publishes the Telegram contact (`--telegram`) |
| `url` | The https:// link, with a text only |
| `clear` | Removes the notice instead; takes no text and no link |
| `confirm` | The environment's name typed again, as a deploy asks |

The role's permission arrives with the environment's next deploy (section 15): until an
environment is deployed with it, the workflow's upload there is refused with AccessDenied.

(`--dry-run` prints what it would upload.) The text is one line of at most 300 characters; the
link is https:// only. The file is cached a minute, so a change reaches an open app within an hour
and a minute, and one started after it at once. A missing, empty or malformed file shows no notice,
and an app that can't read it (offline) keeps the one it had; each read is logged in `logs/notice.log`
in userData. Apps before 1.2.8 never show it.

### The site

OneProfile's site, four pages: <https://oneprofileapp.com/> in prod (its domain, below), and
`<DownloadsUrl>/` in every environment.

| Address | Key in the bucket | What |
| --- | --- | --- |
| `/` | `index.html` (the distribution's default root object) | The home page: what OneProfile does, with pictures of the app, its plans and prices, and the way to the download page |
| `/pricing` | `pricing` | Each plan and its price, as the terms give them (section 4 and 5 of `legal/terms-of-service.md`), and the details of the trial, billing and cancelling |
| `/downloads` | `downloads` | A button for each platform's newest installer with its version, how to open an app Apple and Microsoft don't know (the steps in section 12), and the Telegram community group |
| `/contact` | `contact` | The Telegram community group and updates channel, @keionlv on Telegram (the terms' contact) and Reddit: no form and no email. The Telegram updates channel (`CHANNEL`) is on this page alone |

Each page's key is its address, uploaded as `text/html`, so the addresses are clean with nothing
rewriting them; the releases', terms' and billing pages' keys are as they were. The pages share a
header (Home, Pricing, Download, Contact) and a footer (the terms and privacy pages). Their pictures go to
`site/<name>-<hash>.webp`, named by their content, cached a year; the pages are cached 5 minutes.
The Reddit ads' videos and pictures (`site/ads/reddit/`) go to `ads/reddit/<file>`, as they are
named, cached 5 minutes and linked from no page: Reddit's Ads API takes a creative only by its URL
(`https://oneprofileapp.com/ads/reddit/<file>`), and copies it when a post is made of it.
`npm run site` (`scripts/site.mjs`, the wording in `COPY`, the styles in `site/site.css`) renders
and uploads them; every deploy publishes them (section 15), as it does the terms.

```sh
export AWS_PROFILE=prequal-main
PQ_ENV=prod npm run site -- --dry-run    # renders into release/download/, touching no AWS
PQ_ENV=prod npm run site -- --preview    # renders, then serves it on http://127.0.0.1:8765/, the feeds and terms from prod
PQ_ENV=dev npm run site                  # publishes, then checks each page answers through CloudFront
```

Nothing on it changes with a release: the download buttons link the latest-named installers, and
the download page's one script reads each version from the update feed beside them
(`releases/latest.yml`, `latest-mac.yml`), from its own origin alone. Without the script the
buttons still download the newest installers, and say "Latest version". The pages load nothing
from anywhere else: no font, script, analytics or pixel. A release shows on the download page
within a minute (the feeds' caching).

**The pictures** (`site/images/`) are the app with the made-up John and Jane Doe, never anyone's
real profile: the ad pictures, `node scripts/hidden-launch.mjs -- --snapshot <dir> --ad-shots` after
`npm run build` (a snapshot keeps a userData of its own; docs/hidden-launch.md), each picture's text beside it to check.
Only pictures whose text names no bank or card issuer and no bot check are used: `hero-light` and
`hero-dark` are `04-sites-simple-light` and `-dark` at 1600 wide, `yolo` and `quotes` the sidebar
of `06-yolo-start` and `05-sites-quote` (692 wide, from 200 and 420 down, 1180 tall), as WebP:

```sh
cwebp -resize 1600 0 -q 80 <dir>/04-sites-simple-light.png -o site/images/hero-light.webp
sips -c 1180 692 --cropOffset 200 0 <dir>/06-yolo-start.png --out yolo.png && cwebp -q 82 yolo.png -o site/images/yolo.webp
```

**What it claims** is what the app and the catalog back: its sign-ups (`SIGNUPS`) are the sign-up
sites of `src/main/sites/` (`<name>-signup.ts`, every one in the catalog), counted as it renders and
rounded down to the hundred, "2,400+" for 2,431; the free trial asks for no card (the referral page
says so too); a prequalification is submitted only when its page says the check won't affect the
credit score (YOLO's own words). No price is on it.

### The site's domain

Prod's downloads distribution also answers at `oneprofileapp.com` and `www.oneprofileapp.com`
(`domain` in `infra/lib/environments.ts`; dev and staging have none), and `www` redirects to the
same path at `oneprofileapp.com` (a CloudFront Function, `wwwRedirect` in
`infra/lib/distribution.ts`). The installers, feeds and pages are the same files at either
address. The app and its links keep `<DownloadsUrl>` (CloudFront's own domain), which goes on
answering, so no installed app changes.

The domain is registered at Cloudflare, and its DNS stays there: the stack makes no DNS record.
Its certificate, for both names, is requested by hand in ACM in us-east-1, the region CloudFront
takes certificates from, and `environments.ts` names it by its id alone. A deploy with the domain
fails until the certificate is issued, so set it up in this order:

1. ACM's two validation records, in Cloudflare's DNS for `oneprofileapp.com`: each a **CNAME**,
   **DNS only** (grey cloud), as ACM shows them:

   ```sh
   aws acm describe-certificate --region us-east-1 --certificate-arn arn:aws:acm:us-east-1:<account>:certificate/4e5323bc-3983-4e43-a8d4-84f3b66ee51b \
     --query 'Certificate.[Status, DomainValidationOptions[].ResourceRecord]'
   ```

   Wait for `ISSUED` (minutes, once Cloudflare serves the records). Keep the records: ACM renews
   the certificate through them.
2. Deploy prod (section 15), which adds the names to the distribution.
3. The site's two records in Cloudflare, each **DNS only** (grey cloud: Cloudflare's proxy in
   front of CloudFront would put its own certificate and caching in front of CloudFront's):

   | Type | Name | Target |
   | --- | --- | --- |
   | CNAME | `oneprofileapp.com` (`@`) | prod's CloudFront domain, `d1szvn61jilevt.cloudfront.net` (Cloudflare flattens a CNAME at the apex) |
   | CNAME | `www` | `d1szvn61jilevt.cloudfront.net` |

4. Check: `curl -sI https://oneprofileapp.com/` (and `/downloads`, `/contact`) answers `200` with `text/html`, and
   `curl -sI https://www.oneprofileapp.com/legal/privacy-policy.html` answers `301` to
   `https://oneprofileapp.com/legal/privacy-policy.html`.

## 14. Administering accounts

`backend/scripts/admin.ts` changes what an account may do, with the operator's own AWS credentials
(section 3): the app can't call it, and no function or route can make its changes. It finds the
account in the environment's user pool by its email or user id, works on the table
`prequal-checker-<env>`, and writes who ran it (the AWS identity's ARN) and when with each change.
From `backend/`:

```sh
export AWS_PROFILE=prequal-main
npm run admin -- --env dev show sam@example.com     # its items, state, access and entitlements
npm run admin -- --env prod disable sam@example.com --reason "chargeback 2026-10-13" --yes
npm run admin -- --env prod enable sam@example.com --yes
npm run admin -- --env prod grant sam@example.com --max-devices 3 --reason "a second laptop" --yes
npm run admin -- --env prod grant sam@example.com --clear --yes
npm run admin -- --env prod plan run                              # what Run allows
npm run admin -- --env prod plan run --max-devices 2 --yes        # for every Run account, at once
npm run admin -- --env dev owner owner@example.com --invite       # the owner's account, made if there is none
npm run admin -- --env dev temporary-password tess@example.com    # a new temporary password, for an account never signed in
npm run admin -- --env dev audit                                  # who changed whose role, newest first
npm run admin -- --env prod min-version                           # the oldest app version prod serves
npm run admin -- --env prod min-version 1.3.0 --yes               # every older app shows Update required
npm run admin -- --env prod min-version --clear --yes             # every version served again
npm run admin -- --env prod backup sam@example.com                # the account's backup: versions and size, never its content
npm run admin -- --env prod backup sam@example.com --delete --yes # deleted, every version: part of closing an account
```

| Command | What it does |
| --- | --- |
| `show <user>` | The account's state, access decision, plan and entitlements, and its items: its devices, its profile claims and its session among them |
| `disable <user> --reason "<why>"` | Every route refuses the account (`403 account_disabled`) and `GET /me` says `DISABLED`, until it is enabled |
| `enable <user>` | Turns it back on |
| `grant <user> [--max-devices N] [--max-profiles N] [--swaps-per-30-days N] --reason "<why>"` | Overrides those of the plan's limits for this account (its `ENTITLEMENTS` item) |
| `grant <user> --clear` | Removes the account's overrides |
| `plan <pro\|run\|business> [the same limits]` | Shows what a plan allows, or changes it for every account on it (its `PLAN#` item) |
| `subscription <user> --status <ACTIVE\|PAST_DUE\|CANCELLED\|EXPIRED> --plan <pro\|run\|business> [--period-end <time>] [--past-due-since <time>] [--cancel-at-period-end]` | For tests, in dev and staging only: sets the account's subscription (`provider: admin`). A past due one is past due from now unless told; a cancelled one needs `--period-end` |
| `subscription <user> --delete` | For tests: removes it |
| `owner <user> [--invite]` | Makes the account the owner's (the user pool's `owners` group): unrestricted, never billed, and the one that may invite testers in the app (aws-architecture.md, "The owner and testers, as built"). With `--invite`, an email that has no account gets one, its email verified, with a temporary password the command prints once (nothing is emailed or kept: copy it, and sign in with it in the app, which asks for a new one within 3 days); without it, a mistyped address is refused rather than made an owner. Its sign-ins have the role at their next token, within the hour |
| `owner <user> --remove` | Takes the owner's role back, within the hour |
| `temporary-password <user>` | For an account never signed in (a tester, or `owner --invite`'s, whose temporary password ran out after 3 days or was lost): a new temporary password, printed once. An account that has signed in is refused: it resets its own from the app (**Forgot password**). No function or route can set a password, so this is the only way |
| `audit [--limit N]` | The latest records (20 by default) of role changes: each tester invited, granted or cancelled from the app, and each `owner` change, with who made it and when |
| `min-version [<x.y.z>] [--force]` | Shows, or sets, the oldest app version the environment serves (its SSM parameter `/prequal-checker/<env>/min-app-version`; none until set). Every route but `GET /health` and the webhook then refuses an older app `426 update_required` within a minute, the owner's and testers' too (api-contract.md, "Update required"), and the app shows **Update required** until it is updated: on Windows **Update now** installs the update and restarts, on a Mac it opens the download. A version the environment's update feeds (`latest.yml`, `latest-mac.yml`) don't offer yet is refused, as it would leave every app refused with nothing to update to: publish it first (section 12), or add `--force`. An app from before this check (1.2.2 and earlier) sends no version, so it is refused too, and shows the refusal as an error rather than the screen; its own update banner still offers the update |
| `min-version --clear` | Serves every version again: the screen goes within a minute (the app asks `GET /health` again each minute while it shows) |
| `backup <user>` | The account's backup of its profiles (aws-architecture.md, "Backups, as built"): how many versions are kept, their size and the newest's time. What it holds is sealed with the customer's passphrase: nothing here, or anywhere of OneProfile's, can open it |
| `backup <user> --delete` | Deletes it, every version, for good, as the customer's own **Delete backup** does: what closing an account on request does with its backup (the privacy policy's section 9). Its computers stop syncing at their next check |

`show` also says the account's role (`owner`, `tester` or none), its groups and its tester grant.
The owner's role is given only here, never by the app or a route; the owner's own account is made
in each environment with `owner --invite` (prod's at launch), and its testers from the Testers
panel of the app's Admin view, which shows each new tester's temporary password once for the owner
to hand on (OneProfile emails no invite). OneProfile Business accounts are invited from its
Business panel the same way, each at its own monthly price (aws-architecture.md, "OneProfile
Business, as built"); `show` says an account's invitation (`items.business`), and `audit` lists
each invite, price change and end (`business.invite`, `business.price`, `business.end`).

**The owner's role and deploys.** The role is membership of the user pool's `owners` group, and a
group deleted is its members gone: dev's deploy of 2026-10-14 19:28 UTC, from a branch that
predated the group, deleted it, and the next one made it again, empty. The group is now retained
(`DeletionPolicy: Retain`) with its logical id fixed, so a deploy that no longer has it, or would
replace it, leaves it as it is. Membership can still be lost:

- by `owner --remove`, or the group or the account deleted by hand (or with `destroy:dev`);
- by a deploy from a branch that has the group without this retention (made between the owner's
  role and it): its template takes the retention back, and a later deploy from a branch without
  the group then deletes it. **Deploy only from a branch rebased onto `master`**;
- and once a deploy without the group has left it retained outside the stack, the next deploy with
  it fails, as the name is taken (`owners already exists`). Then note its members, delete it,
  deploy, and put them back:

  ```sh
  aws cognito-idp list-users-in-group --profile prequal-main --user-pool-id <UserPoolId> --group-name owners --query 'Users[].Username'
  aws cognito-idp delete-group --profile prequal-main --user-pool-id <UserPoolId> --group-name owners
  npm run deploy:dev          # from infra/
  ```

Whichever way it went, `owner <email>` puts the account back (from `backend/`), as it did for dev's
owner on 2026-10-14: `show <email>` then says `OWNER` and the `owners` group, and the app has the
role at its next token, within the hour, or at once after signing out and in again.

A `<time>` is ISO 8601 in UTC (`2026-11-14T00:00:00Z`), `now`, or `now` plus or minus days, hours
or minutes (`now+30d`, `now-73h`). Every change in prod needs `--yes`. Prod's subscriptions are
written by the payment provider's webhook alone (Phase 8): the script refuses to set one there.


## 15. Deploying from GitHub Actions

Each environment deploys from GitHub Actions with OpenID Connect: GitHub proves the job's identity
to AWS, which hands it credentials for an hour. No AWS key is stored in GitHub.

| Workflow | When it runs | What it deploys |
| --- | --- | --- |
| **Deploy dev** (`.github/workflows/deploy-dev.yml`) | On each push to master, and by hand | dev |
| **Deploy staging** (`deploy-staging.yml`) | Only by hand, from master, with `staging` typed to confirm | staging |
| **Deploy prod** (`deploy-prod.yml`) | Only by hand, from master, with `prod` typed to confirm | prod |
| **Publish the site catalog** (`catalog.yml`, calling `publish-catalog.yml`) | On each push to master that changes `src/main/sites/` | The site catalog alone (section 16), to dev, then staging, then prod, each with its catalog publisher role |
| **Release the app** (`release.yml`) | Only by hand, from master, with the environment's name typed to confirm | The app's installers and update feeds, to that environment's downloads (section 12), with the environment's releaser role, `prequal-checker-<env>-releaser` (`ReleaserRoleArn`) |

Each deploy workflow calls `deploy.yml`, which, in the GitHub environment of the same name:

1. Refuses a run from any branch but master, or whose confirmation isn't the environment's name.
2. Runs the backend's and the infrastructure's tests.
3. Takes the environment's deployer role, `prequal-checker-<env>-deployer` (`DeployerRoleArn`),
   and makes the stack's change set with `cdk deploy --no-execute`.
4. Reads it (`infra/scripts/changeSet.ts check`, its table in the run's summary), and **refuses
   one that replaces or removes the environment's data**: the table, the user pool and its app
   client, the secrets, the downloads, catalog and reports buckets, or the catalog key
   (`DATA_RESOURCES` in `infra/lib/backendStack.ts`). Such a change is deployed from a laptop,
   its diff read first and the captain asked (section 5).
5. Runs it and waits for the stack (`changeSet.ts execute`), then checks the environment's entry in
   `config/backend.json` against the stack's outputs: a changed one is a warning, with the diff to
   commit in the run's summary.
6. Publishes the terms and privacy pages (section 13), the billing pages (section 9), the site
   (section 13) and the phone app (`npm run phone-app`, at `<DownloadsUrl>/phone/`).
7. Takes the catalog publisher role, `prequal-checker-<env>-catalog-publisher`, and publishes the
   site catalog (section 16), unless it is the one published.

Run staging and prod from the **Actions** tab: the workflow, **Run workflow**, branch `master`,
type the environment's name, **Run workflow**. Ask the captain before each.

**The roles** (`infra/lib/github.ts`) are the stack's own, made by its deploy: each trusts GitHub's
OIDC provider for this repository's jobs in its own GitHub environment, run from master, alone:
the token's subject is
`repo:toniojbusiness@266634719/prequal-checker@1418142176:environment:<env>` (this repository's
subjects are immutable, naming the owner and the repository by their numeric ids too, so a renamed
or recreated repository of the same name isn't trusted), and its `ref` claim, which AWS checks as
its own condition key, is `refs/heads/master`. A run's workflow is the one on the ref it runs from,
so a branch that changes a workflow, or adds one, gets an environment's token but none of its
roles: STS answers AccessDenied (checked from a branch on 2026-10-15, for each of dev's roles).
The deployer may change its own stack and
nothing else: it may not assume the CDK bootstrap's deploy role, which could deploy any stack of
the account, so the CDK CLI says "could not be used to assume ... Proceeding anyway" and goes on
with the deployer's own credentials: it makes and runs its stack's change sets, hands
CloudFormation the bootstrap's execution role, uploads to the bootstrap's bucket, reads the catalog
key's public key, and uploads to the downloads bucket's `legal/`, `billing/` and `phone/`, and
nothing else of it. It can't sign a catalog; the publisher can do nothing else. The releaser (the release
workflow's) may read its stack's outputs, list the downloads bucket (so a feed not published yet,
at an environment's first release, answers 404 rather than 403), read and write its `releases/`,
and sign the Mac's update with the catalog key (section 12), and nothing else: the release job
runs `npm ci` and electron-builder, so it never holds the deployer, and it can't publish a
catalog, whose bucket is the publisher's.

**The repository's Actions settings** (set on 2026-10-15): every action must be pinned to a full
commit SHA, and only GitHub's own actions and `aws-actions/*` may run (a workflow naming another,
or one at a tag, fails to start). To read them, or set them again:

```sh
R=repos/toniojbusiness/prequal-checker
gh api $R/actions/permissions                    # allowed_actions: selected, sha_pinning_required: true
gh api $R/actions/permissions/selected-actions   # github_owned_allowed: true, patterns_allowed: aws-actions/*
gh api -X PUT $R/actions/permissions -F enabled=true -f allowed_actions=selected -F sha_pinning_required=true
gh api -X PUT $R/actions/permissions/selected-actions -F github_owned_allowed=true -F verified_allowed=false -f 'patterns_allowed[]=aws-actions/*'
```

As the roles come with the stack, an environment's first deploy is from a laptop (section 5), and
GitHub Actions deploys it from then on. Deleting dev deletes its roles too: deploy it again from a
laptop before the workflow can.

**Once, in AWS** (done for 976033325938 on 2026-10-14): GitHub's OIDC provider, which every
environment's roles trust. It is the account's, so no stack owns it: deleting dev leaves it.

```sh
aws iam create-open-id-connect-provider --profile prequal-main --url https://token.actions.githubusercontent.com --client-id-list sts.amazonaws.com --tags Key=app,Value=prequal-checker
```

**Once, in GitHub**: the repository's variables `AWS_ACCOUNT_ID` (`976033325938`) and `AWS_REGION`
(`us-east-1`), set on 2026-10-14, which the workflow names the roles with; and the environments
`dev`, `staging` and `prod`. GitHub's plan for this private repository enforces neither required
reviewers nor an environment's deployment branches (launch checklist, step 1), so staging and prod
are guarded by the workflows themselves: run by hand, refused from any branch but master, with the
name typed. Only the repository's owner can run a workflow or push a branch. With GitHub Pro, prod
(and staging) can also wait for the owner's approval of each run, and take deploys from master
alone (launch checklist, optional).

**Dev and laptop deploys**: dev is deployed from master on each merge, so a deploy of a branch to
dev from a laptop (to try a change before it merges) lasts until the next merge. CloudFormation
takes one update of a stack at a time: a deploy started while another runs fails at once, changing
nothing; run it again.

## 16. Publishing the site catalog

A customer build carries no site: it runs the environment's site catalog, which `GET /sites` hands
to a signed-in account that may use the app on one of its computers (aws-architecture.md, "Phase 6,
as built"). `npm run catalog` (`scripts/catalog.mjs`) builds it from the checkout's
`src/main/sites/` (the bundle `node build.mjs` writes as `dist/sites.js`, the site files checked as
the build checks them), signs its manifest with the environment's KMS key, checks the signature
with the app's own check against `config/backend.json`'s `catalogPublicKey`, and uploads the
version's script and signed manifest, then `catalog/current.json`, which names the one handed out.
A catalog whose script is the one published is not published again.

```sh
PQ_ENV=dev npm run catalog -- --dry-run   # builds it into release/catalog/dev/, touching no AWS
PQ_ENV=dev npm run catalog                # signs and publishes it (the deployer's credentials)
PQ_ENV=dev npm run catalog -- --force     # a new version even of the same script (a rollback)
```

Only the deployer (IAM Identity Center's AdministratorAccess roles, `catalog.signers` in
`infra/lib/environments.ts`), the environment's publisher role and its releaser role (which signs
the Mac's update with it, section 12, but can't publish a catalog) may sign: the key's policy
names them, and no function may use the key. Signed-in apps take a new catalog at their next check: at
the start, at a sign-in, and every 30 minutes.

**From GitHub Actions** (section 15): as each deploy's last step, dev's on every push to master,
staging's and prod's when their workflow is run; and, without a deploy, all three on each push to
master that changes `src/main/sites/` (`.github/workflows/catalog.yml`), dev's first, then
staging's, then prod's, each only once the one before it is published and read back. So a merged
site reaches every environment's apps within the 30 minutes, prod's included. GitHub's OpenID Connect token is traded for the
environment's publisher role `prequal-checker-<env>-catalog-publisher` (`CatalogPublisherRoleArn`),
made by the stack and trusted only for this repository's jobs in the GitHub environment of the
same name, which may upload a catalog, sign one and read its stack's outputs. No AWS key is stored
in GitHub. Each environment's catalog must be published before its first customer build is
released: until one is, `GET /sites` answers `503 catalog_unavailable`, and the app has no sites.

## 17. Launch checklist

Staging first, then prod, each released only once the captain says so. The commands run from the
checkout's root unless they say otherwise, with the deployer's credentials (section 3):

```sh
export AWS_PROFILE=prequal-main AWS_REGION=us-east-1 CDK_DEPLOY_ACCOUNT=976033325938 CDK_DEPLOY_REGION=us-east-1
```

`<owner email>` is the captain's own address for the app. Nothing here sets up email: the only
email OneProfile sends is a forgotten password's code, or a changed email's, from Cognito's own sender (section 10).

### Before either release

1. **GitHub environments take deploys from master alone**, once the plan enforces it. On GitHub's
   free plan this private repository's branch policies are not enforced: staging's, turned on with
   no branch in it, still let the Deploy staging workflow run from master on 2026-10-15. What
   refuses another branch is the roles' trust (section 15): since 2026-10-15 each names master's
   `ref`, so a branch that changes a workflow, or adds one, can run a job in an environment but
   gets none of its AWS roles. The workflows' own check (from master, the name typed) keeps a run
   of master's workflows from another branch from going further. With GitHub Pro, the policies
   below hold too; `dev` takes any branch until this:

   ```sh
   R=repos/toniojbusiness/prequal-checker
   gh api -X PUT $R/environments/prod -F 'deployment_branch_policy[protected_branches]=false' -F 'deployment_branch_policy[custom_branch_policies]=true'
   gh api -X PUT $R/environments/dev -F 'deployment_branch_policy[protected_branches]=false' -F 'deployment_branch_policy[custom_branch_policies]=true'
   for env in dev staging prod; do gh api -X POST $R/environments/$env/deployment-branch-policies -f name=master -f type=branch; done
   for env in dev staging prod; do gh api $R/environments/$env/deployment-branch-policies --jq "\"$env: \" + ([.branch_policies[].name] | join(\",\"))"; done   # each: master
   ```

2. **Confirm the alarm emails.** Each environment's deploy subscribes `toniojbusiness@gmail.com`
   to its alarm topic (`ALARM_EMAIL` in `infra/lib/environments.ts`), and AWS emails "AWS
   Notification - Subscription Confirmation" once: open its **Confirm subscription** link. Until
   then nothing is sent. To check, or to send the email again:

   ```sh
   aws sns list-subscriptions-by-topic --topic-arn arn:aws:sns:us-east-1:976033325938:prequal-checker-<env>-alarms --query 'Subscriptions[].SubscriptionArn'   # PendingConfirmation until confirmed
   aws sns subscribe --topic-arn arn:aws:sns:us-east-1:976033325938:prequal-checker-<env>-alarms --protocol email --notification-endpoint toniojbusiness@gmail.com
   ```

3. **Roll the Stripe test key that was pasted in chat** (dev's sandbox): in the Stripe Dashboard,
   in the test-mode sandbox, **Developers > API keys > Secret key > Roll key**, the old key
   expiring in an hour. Put the new one in dev's secret, without it passing through the shell's
   history:

   ```sh
   umask 077; read -rs KEY; printf %s "$KEY" > ~/stripe-key.txt; unset KEY
   aws secretsmanager put-secret-value --secret-id prequal-checker/dev/stripe-secret-key --secret-string file://$HOME/stripe-key.txt
   rm ~/stripe-key.txt
   ```

   The functions read it within 5 minutes. Never paste a key into a chat or a ticket: a pasted key
   is rolled.

### Releasing staging

4. **Its first deploy, from a laptop** (it makes the stack and its GitHub roles). Read the diff:
   every resource new.

   ```sh
   cd infra
   npm run diff -- -c env=staging
   npm run deploy:staging          # writes config/backend.json's staging entry
   cd ..
   ```

   Commit `config/backend.json` (a pull request of its own), so apps built for staging reach it.
5. **Its Stripe sandbox**: a sandbox of its own (Dashboard, **Sandboxes > Create**), its test
   secret key in `prequal-checker/staging/stripe-secret-key`, then both plans' products, Pro's
   monthly price, the portal and the webhook (section 9):

   ```sh
   umask 077; read -rs KEY; printf %s "$KEY" > ~/stripe-key.txt; unset KEY
   aws secretsmanager create-secret --name prequal-checker/staging/stripe-secret-key --tags Key=app,Value=prequal-checker Key=env,Value=staging --secret-string file://$HOME/stripe-key.txt
   rm ~/stripe-key.txt
   cd backend && npm run stripe -- --env staging setup --dry-run && npm run stripe -- --env staging setup && cd ..
   ```

6. **The pages and the catalog**: **Actions > Deploy staging > Run workflow**, branch `master`,
   type `staging`. It deploys (no changes now), publishes the terms, privacy and billing pages and
   the site catalog. From then on every staging release is this one step.
7. **The app**: **Actions > Release the app > Run workflow**, branch `master`, environment
   `staging`, type `staging` (section 12), once the environment has the Mac's signing secrets
   (section 12, "The Mac's signing identity"). It publishes `package.json`'s version.
8. **The owner's account**: `cd backend && npm run admin -- --env staging owner <owner email> --invite`,
   which prints its temporary password once; the first sign-in in the app sets your own.
9. **Try it**: the Windows checklist ([windows.md](windows.md), "Testing a release on a Windows
   PC") against staging, and on the Mac.

### Releasing prod

**Recommended first (not done): keep a change set from reaching prod.** Since 2026-10-15 only
master's runs get an environment's GitHub roles (section 15), but every stack's change sets still
run as the CDK bootstrap's execution role, `cdk-hnb659fds-cfn-exec-role-976033325938-us-east-1`,
whose policy is AdministratorAccess, and dev, staging and prod share account 976033325938. So
whatever reaches master can, through dev's own stack on its next deploy, make a role that reads or
deletes prod's table and user pool. Either closes it, and both are free:

- **Prod in an account of its own** (the stronger): an AWS Organizations member account for prod,
  bootstrapped there (`cdk bootstrap aws://<prod account>/us-east-1`), with GitHub's OIDC provider
  made there too (section 15) and the repository's `AWS_ACCOUNT_ID` read per environment. Dev's
  and staging's change sets, whatever they make, can then reach nothing of prod's, and neither can
  a Lambda concurrency burst on dev (one account's limit is shared).
- **A scoped execution policy**: a customer-managed policy allowing only what the stack makes
  (Lambda, API Gateway, DynamoDB, Cognito, S3, CloudFront, KMS, Secrets Manager, SNS, CloudWatch
  and Logs, on resources named `prequal-checker-<env>-*` where the service allows it), handed to
  the bootstrap with `cdk bootstrap --cloudformation-execution-policies <policy arn>`. IAM is the
  hard part: `iam:CreateRole` and `iam:PutRolePolicy` limited to `role/prequal-checker-*` and
  bound by a permissions boundary that every role the stack makes carries, or a role it makes can
  still be given anything.

10. **Its first deploy, from a laptop**, the diff read (every resource new), then commit
    `config/backend.json`:

    ```sh
    cd infra && npm run diff -- -c env=prod && npm run deploy:prod && cd ..
    ```

11. **Stripe, test mode first**: prod's own Stripe account, its test key in
    `prequal-checker/prod/stripe-secret-key` (`create-secret`, as in step 5), and
    `cd backend && npm run stripe -- --env prod setup --dry-run && npm run stripe -- --env prod setup --yes`
    (Run's meter, Pro's and Run's products and prices, the portal, the webhook).
12. **The pages and the catalog**: **Actions > Deploy prod > Run workflow**, branch `master`, type
    `prod`. From then on every prod release is this one step.
13. **The app**: **Actions > Release the app > Run workflow**, branch `master`, environment
    `prod`, type `prod` (section 12), once prod has the Mac's signing secrets (section 12, "The
    Mac's signing identity").
    The links to give customers are `<DownloadsUrl>/releases/OneProfile-latest-win-x64.exe` and
    `-mac-universal.dmg`, with section 12's words for the unknown-developer warnings.
14. **The prod owner's account**: `cd backend && npm run admin -- --env prod owner <owner email> --invite --yes`.
    It prints a temporary password once (nothing is emailed); the first sign-in sets your own.
15. **Check it end to end in test mode** (section 9, "Checking it"), with a test account: a
    checkout of each plan with 4242 4242 4242 4242 turns `GET /me` `ACTIVE`, and on Run a YOLO
    run counts once on the card and in **Billing > Meters**. Delete the account after
    (`aws cognito-idp admin-delete-user`, and its Stripe test customer).
16. **Go live with Stripe**: in prod's Stripe account, activate payments (business details, bank
    account), then put its live secret key in prod's secret and make live mode's meter, products,
    prices, portal and webhook, whose signing secret the script puts in the stack's `PaymentWebhookSecret`:

    ```sh
    umask 077; read -rs KEY; printf %s "$KEY" > ~/stripe-key.txt; unset KEY
    aws secretsmanager put-secret-value --secret-id prequal-checker/prod/stripe-secret-key --secret-string file://$HOME/stripe-key.txt
    rm ~/stripe-key.txt
    cd backend && npm run stripe -- --env prod setup --live --dry-run && npm run stripe -- --env prod setup --live --yes
    aws secretsmanager describe-secret --secret-id $(aws cloudformation describe-stacks --stack-name PrequalChecker-prod --query "Stacks[0].Outputs[?OutputKey=='PaymentWebhookSecretArn'].OutputValue" --output text) --query LastChangedDate   # just now
    ```

    The functions use the live key within 5 minutes. In the Dashboard, **Developers > Webhooks**
    shows the live endpoint for prod's `/webhooks/stripe`.

### Optional, later

- **Required approval for each prod run**: with GitHub Pro ($4 a month), prod's environment can
  wait for the owner's approval of each run, beside the typed confirmation. One setting:

  ```sh
  gh api -X PUT repos/toniojbusiness/prequal-checker/environments/prod --input - <<'EOF'
  {"reviewers":[{"type":"User","id":266634719}],"prevent_self_review":false,"deployment_branch_policy":{"protected_branches":false,"custom_branch_policies":true}}
  EOF
  ```

  (`266634719` is the owner's GitHub user id.) The same for staging, if wanted.

## Deployed so far

**dev**, on 2026-10-14 (UTC), from a laptop with the `prequal-main` profile (IAM Identity Center,
AdministratorAccess, account 976033325938):

```sh
cd infra
npx cdk bootstrap aws://976033325938/us-east-1 --profile prequal-main
npx cdk deploy -c env=dev -c account=976033325938 -c region=us-east-1 --profile prequal-main --outputs-file cdk-outputs/dev.json
node scripts/appConfig.ts dev
```

(`AWS_PROFILE=prequal-main npm run deploy:dev` does the same.) Every resource was new, none replaced.
`GET /health` answered 200 `{"status":"ok","environment":"dev","version":"0.1.0"}` and `GET /me`
without a token 401. `config/backend.json`'s dev entry was written from the outputs and committed;
the app built for dev (`npm start`) reaches it.

**Dev was then made afresh** once, as the stack was split into a construct a feature area
(aws-architecture.md, "How `infra/` is laid out"), which moved every resource to a new logical id.
CloudFormation would have created each anew before deleting the old, and the named ones (the
table, functions, log groups) would have collided. Dev holds no customer data, so:

```sh
cd infra
export AWS_PROFILE=prequal-main
npm run destroy:dev     # answer y
npm run deploy:dev      # writes config/backend.json's new dev entry: commit it
```

Staging and prod, deployed after the split, never need this: the table's, user pool's, app
client's, secret's and downloads bucket's logical ids are now fixed, whichever construct they sit in.

**dev's downloads** (Phase 7), on 2026-10-14 (UTC): `npm run diff -- -c env=dev` showed only new
resources (the bucket, its policy, the distribution, its origin access control and cache policy),
none replaced; `npm run deploy:dev` made them, and `config/backend.json`'s dev entry gained its
`downloadsUrl`, `https://d1r2n51vn8gbz.cloudfront.net`. Test releases 1.0.0 and then 1.0.1 were
published to it (`PQ_ENV=dev npm run release`, then `-- --version 1.0.1`); an installed 1.0.0 on a
Mac showed "A new version is available: OneProfile 1.0.1" with its download, and the Windows
updater, run on the Mac against the same feed, downloaded the 1.0.1 installer and checked its
SHA-512.

A later dev deploy that day deleted the downloads bucket and distribution and made them anew, so
dev's `downloadsUrl` is now `https://ds8hgu56nq2pu.cloudfront.net` (`npm run app-config -- dev`
from the stack's outputs). The draft terms and privacy pages, version 2026-10, were published to it
(`PQ_ENV=dev npm run legal`, section 13); the final ones and test release 1.0.0 were published to
it at launch (below).

**dev, signing in (Phase 3)**, on 2026-10-14 (UTC), with `npm run diff -- -c env=dev` read first:
nothing replaced. The user pool and app client were updated in place (self sign-up, device
tracking, the emails' wording, 10 minutes for a sign-in's steps), `GET /me` given the table, and
`POST /terms` added with its function. The app signed up, confirmed, signed in (SRP, then as its
remembered device), refreshed, accepted the terms and signed out against it. Its first deploy came
from a branch begun before Phase 7's, so it took the downloads bucket and distribution out of the
stack (the later deploy above): CloudFront's distribution was deleted, and the bucket, which held
the test releases, was left in the account outside the stack
(`prequalchecker-dev-downloadsbucket-vczv84xmteyx`; emptied and deleted later that day, with
Phase 4's deploy). Its deploy after rebasing onto Phase 7 made them anew; `GET /me` links the
terms' documents under the new `downloadsUrl`.

**dev, accounts, trials and plans (Phase 4)**, on 2026-10-14 (UTC), with the diff read first: the
fingerprint secret new, `GET /me`'s policy, code and environment and `POST /terms`' code updated in
place; nothing replaced. CDK's CLI found no credentials in the `prequal-main` SSO profile from an
agent's shell ("Need to perform AWS calls ... but no credentials have been configured"), so the
diff and deploy ran with the profile's short-lived credentials in the environment:

```sh
eval "$(aws configure export-credentials --profile prequal-main --format env)"
cd infra && npx cdk deploy -c env=dev -c account=976033325938 -c region=us-east-1 --outputs-file cdk-outputs/dev.json
```

`config/backend.json` didn't change. End to end, with two test accounts made for it (an
administrator's `admin-create-user`, no email sent) and deleted after, with every item they made:
the app built for dev, signed in as the first, asked for the terms and then showed "Pro trial -
23 h left" (its `TRIAL` 24 hours on the server's clock, the computer's `TRIALCOMPUTER#` claim, and
`PLAN#pro` seeded); the second, signed in from the same Mac, showed "Expired - this computer
already had a free trial". The admin script then set the second's subscription to each state, and
`GET /me` and the app's own `getPlan` answered each: active; past due 24 hours (access, the grace
ending in 2 days) and 73 hours (no access); cancelled with its period ahead (access) and an hour
past (expired); expired; disabled and enabled again; an override of 3 devices. The first's trial,
its end set an hour in the past, answered expired (`trial_ended`); without a machine key,
`computer_unidentified`; from a computer that never had a trial, the second got its own. The
function's log showed every request answered 200. The draft privacy policy, with the trial records,
was published to dev (`PQ_ENV=dev npm run legal`).

**dev, devices (Phase 5, step 4)**, on 2026-10-14 (UTC), after rebasing onto master and with the
diff read first: the four device and profile functions, their roles, log groups and routes new;
`GET /me`'s policy (`UpdateItem`, for the profile salt) and every function's code updated in place;
nothing replaced. The sending identity, `quietharbor@maxxspace.com`, was verified in SES first.
Dev's first code showed that SES's sandbox authorizes a send against the recipient's identity too
("not authorized to perform ses:SendEmail on resource ...identity/<the recipient>"), so a sandboxed
environment's grant is any identity of the account, from the sender's address alone; and that an
unused value in a transaction's expression is refused (a pending device's activation sent one,
which a test now catches for every write). Both were fixed and deployed the same hour.

End to end, with three test accounts made for it (an administrator's `admin-create-user`, their
mail.tm addresses verified in SES, subscriptions set with the admin script) and deleted after, with
every item they made and their SES identities: the app's own services (its `Backend`, one userData
folder a computer) registered computers against dev and read each code from the account's
mailbox. Starter's first computer waited on its code and was added with it; its second was refused
(`device_limit_reached`, 1). Pro took 2 and refused a third. Removing one signed it out at its next
request, with the app's explanation, and its refresh token was then refused by Cognito
(`NotAuthorizedException`: the removed device forgotten); a slot freed, another computer was added,
and the third removal in 30 days was refused with the day the next frees up. The removed computer,
signed in again, was no longer refused as removed and was held to the plan's computers. Wrong codes
counted down from 4 tries left; after 5, even the right one was refused; a new code within the
minute was refused; one a minute on came; an expired one (its end moved to a minute ago in the
table) was refused, and a fresh one added the computer. Starter claimed one person and refused a
second distinct one, the same one again using nothing; a computer not added couldn't claim; Pro
claimed two. The same person claimed on the Starter and the Pro account is two unrelated
`PROFILE#` keys. The app built for dev, run as a second Starter computer, showed the limit and the
other computer, removed it after its confirmation, took the emailed code, and listed itself.

**dev, the site catalog (Phase 6, step 5)**, on 2026-10-14 (UTC), from the branch rebased onto
Phase 5's devices, with `npm run diff -- -c env=dev` read first: only new resources (the catalog's
KMS key and alias, its bucket and bucket policy, `GET /sites`' function, role, log group, route and
integration, the publisher role and its policy) and three outputs; nothing changed or replaced.
GitHub's OIDC provider was made once first (section 15). `npm run app-config -- dev` wrote dev's
`catalogPublicKey`; `PQ_ENV=dev npm run catalog` published dev's first catalog
(`20261014T164148Z-efaeb03955e5`: 951 sites, 0.87 MB), and again said "Unchanged" with nothing new.
End to end, with one test account made for it (an administrator's `admin-create-user`, its mail.tm
address verified in SES) and deleted after with its SES identity, mailbox and every item it made,
and the customer build (`PQ_BUILD=customer`) run in its own home folders with a mock keychain:
signed out, the list said to sign in; signed in, to accept the terms (`403 terms_required`); with
them accepted, that this computer wasn't set up (`device_pending`); with its emailed code entered,
it downloaded the catalog through `GET /sites`' link, checked it and listed its 951 sites, kept
encrypted (`userData/catalog/`). A changed site file (a site's name), published with
`npm run catalog`, reached the app at its next start, and the file restored and published again
reached the running app; an unchanged catalog was answered 304 and not downloaded. A catalog in
the bucket signed by another key was refused, by the app with a copy (kept, and the refusal logged)
and by a second computer of the account without one (no sites, saying why), and none of its code
ran. The account disabled, and then given an expired subscription with the admin script, was
refused at once (`account_disabled`, `account_expired`), its copy no longer used. With the
backend unreachable (a build pointed at an address that refuses), the copy ran within the day and,
its last authorization moved 25 hours back, no longer; reached again, the sites came back. The
shared test spool ran `orvis-signup` in test mode from the dev catalog's verified script (the job's
`sites` folder), done, stopped on its create button.

**dev, the owner and testers**, on 2026-10-14 (UTC), after rebasing onto step 5 and with the diff
read first: the `owners` user pool group, the three `/admin/testers` functions, their roles, log
groups and routes new; every function's code updated in place; nothing replaced. It came from
before the catalog publisher's immutable OIDC subject was merged, so it set that role's trust back
to the plain `repo:toniojbusiness/prequal-checker:environment:dev` subject until dev's next deploy
from master puts the immutable one back.

End to end, with test accounts made for it (an ordinary one with an admin-set Pro subscription, a
test owner, and three testers the owner invited, their mail.tm addresses verified in SES where they
added a computer) and deleted after, with every item and record they made and their SES identities.
The ordinary account was refused `403 owner_required` on all three owner routes, with or without
headers claiming the role; Cognito refused it setting a groups attribute on itself, and adding
itself to the group without AWS credentials. The admin script's `owner` put the test owner in the
group: its access token then carried `cognito:groups ["owners"]`, `GET /me` said `OWNER` with every
limit null, and it added 4 computers (each with its emailed code), claimed 3 people and removed 3
computers in a row; a computer of it still waiting on its code was refused the owner routes. The
owner invited a tester from the app's service: Cognito emailed the temporary password, the first
sign-in asked for a new one, and the tester was `TESTER` on Pro with no trial, added its computer and
claimed a person. Cancelled, it was refused at its next request (`tester_ended`); granted again, it
had access back. A tester given an end 150 seconds ahead was refused once it passed. `audit` listed
each action with who made it, and `owner --remove` took the role from the next sign-in. The app
built for dev, signed in as the test owner on a new computer, showed "Owner · unrestricted, never
billed" and the Testers card, invited a tester by email (the invite arrived), listed it and ended its
access after asking.

The owner's own dev account was then made with `owner <email> --invite`: Cognito emailed it a
temporary password, and it is in `owners`, waiting on its first sign-in. Device codes in dev reached
only addresses verified in SES's sandbox (section 10), so its address, and a dev tester's, was
verified there before a computer was added (a tester's, by the owner's invite); since #34 no
device code is emailed.

**dev, payments with Stripe (Phase 8, step 8)**, on 2026-10-14 (UTC), from the branch rebased
onto Phase 6's catalog, with `npm run diff -- -c env=dev` read first: the three payment functions,
their roles, log groups, routes and integrations, and the `StripeSecretKeyName` output new; every
function's code updated in place; nothing replaced, and `PaymentWebhookSecret` untouched (Stripe's
signing secret, put in it before the deploy, was still there after). That deploy took out the
owner and testers' resources, deployed to dev from their branch before it merged; once it merged,
dev was deployed again from this branch rebased onto it: the owners group, the testers' routes
and the payment routes all in place (that diff took out the session lease's resources, step 9's,
deployed from its branch before it merged), nothing replaced, and Stripe's signing secret still in
`PaymentWebhookSecret`. There a fresh account checked out Pro and turned `ACTIVE` through the
webhook, the bad deliveries were refused again, and a test owner (the admin script's `owner`) was
refused a checkout (`403 billing_exempt`; the app says the account isn't billed). The owner's
test key was already in `prequal-checker/dev/stripe-secret-key`; `npm run stripe -- --env dev
setup` made the products, prices, portal settings and webhook endpoint, and said nothing changed
when run again; `PQ_ENV=dev npm run billing-pages` published the pages to come back to. The first
deploy's checkout failed on a variable the function wasn't given (the user pool's id, for the
account's email), which a test now holds; it was fixed and deployed the same hour.

End to end, with three test accounts made for it (an administrator's `admin-create-user`) and
deleted after with every item they made, their Stripe customers and the test clock, through the
app's own services (`Backend`: the sign-in, `SubscriptionService` and `UpgradeService`, the page it
opens driven in a browser):

- On a trial, **Get Pro** opened Stripe Checkout for $59.95 a month with the account's email filled
  in; paid with 4242 4242 4242 4242, the webhook's `checkout.session.completed`,
  `customer.subscription.created` and `invoice.paid` turned `GET /me` `ACTIVE`, Pro, renewing in a
  month, within seconds. Asked again, the checkout sent the account to the portal rather than sell a
  second subscription.
- A forged signature, a real one 10 minutes old (a replay) and none were each answered `400
  signature_invalid`; a handled event sent again answered `200` and changed nothing ("seen before").
- Through the portal: Pro to Starter confirmed ($0.00 due, the unused time credited) gave `GET /me`
  Starter and 1 computer; Starter to Pro from **Upgrade to Pro** ($19.96 due) gave Pro; **Manage**
  then **Cancel subscription** (Stripe sets `cancel_at` to the period's end) gave `CANCELLED` with
  access until the period's end, which the app built for dev showed, signed in to the account, as
  "Subscription cancelled" with **Resubscribe**.
- On a test clock, Starter paid with 4242, then the customer's card changed to one whose charges
  fail and the clock moved past the renewal: the payment failed and `GET /me` said `PAST_DUE`, with
  access for 3 days from the failure (`graceEndsAt`); the failure moved 73 hours back in the table,
  no access (`payment_past_due`). A test clock's events carry the real time, so the grace runs on
  the real clock there too.

**dev, codes that can't be sent, and the owner's role kept**, on 2026-10-14 (UTC), after rebasing
onto Stripe (step 8) and the session lease (step 9), with the diff read first: nothing deleted or
replaced; the `owners` group given `DeletionPolicy` and `UpdateReplacePolicy: Retain`; the tester
invite's role given SES's `GetAccount`, `VerifyEmailIdentity` (on `*`, the only resource IAM takes
for it, as the first deploy's `AccessDenied` showed) and `GetEmailIdentity`, and its
`CODE_EMAIL_SANDBOX`; every function's code updated in place. Before it, the owner's account was put
back in `owners` with `owner <email>` (a deploy from a branch before the group had deleted it at
19:28 UTC), and its address verified in SES.

End to end, with a test account and a tester made for it on mail.tm addresses not verified in SES,
and deleted after with their items, records, identities and mailboxes: adding a computer answered
`503 code_not_sent` (`address_unverified`), the app's view said the code wasn't sent and why, and the
table had no code and no send counted; Try again at once was refused the same way, not held back.
With the address verified through SES's link, Try again sent the code, counted once, and it added
the computer. The admin script's `owner` gave the account the role (`cognito:groups ["owners"]`,
`GET /me` `OWNER`). Its invite of the tester made the tester's SES identity and said they must open
AWS's link; invited again unopened, SES emailed the link again; opened, the next invite said nothing
of it; the tester's first sign-in then had its code emailed and added its computer. The app built
for dev, in its own home folders, showed the card's "Code not sent" with the reason and Try again,
then, the address verified, the code's field, and the code added the computer.

**dev, deploys from GitHub Actions and the alarm (launch, step 12)**, on 2026-10-14 (UTC), from
the branch on master, with `npm run diff -- -c env=dev` read first: the alarm topic, its policy,
the email subscription for `toniojbusiness@gmail.com` and the 5xx alarm, and the deployer role and
its policy new; every function's code updated in place; nothing replaced. (Dev had been deployed
from an unmerged branch, whose test was done; that deploy took its additions, an SES grant of the
testers' function and its code, back out until it merged; once it had (#28, the entry above),
dev was deployed again from this branch with it, the diff giving back that grant and the owners
group's retain policies and nothing else.) The subscription waits on its
confirmation (section 17, step 2). Then GitHub Actions deployed dev twice from the branch (a
temporary trigger, since removed): the deployer role's credentials made the change set ("could not
be used to assume ... Proceeding anyway" for the bootstrap's roles, as meant), `changeSet.ts`
listed it (the alarm's description, changed for the test and back) and ran it, `config/backend.json`
was unchanged, the final terms, privacy and billing pages were published, and the catalog was the
one published.

Test release 1.0.0 was published to dev's downloads (`PQ_ENV=dev npm run release`, from a Mac):
`https://ds8hgu56nq2pu.cloudfront.net/releases/OneProfile-latest-win-x64.exe` and
`-mac-universal.dmg` answer, with their feeds. Then the release workflow published test release
1.0.1 to dev from the branch (a temporary trigger, since removed, with `--version 1.0.1`): a Mac
runner built both platforms, refused nothing, and uploaded them with dev's deployer role (its
`releases/` grant deployed by GitHub Actions first); both feeds name 1.0.1. Dev's next release
from the workflow needs `package.json`'s version raised past 1.0.1; staging and prod start at
1.0.0. The old dev downloads bucket left outside the stack
(`prequalchecker-dev-downloadsbucket-vczv84xmteyx`) was already gone: the account's buckets are the
bootstrap's and the dev stack's catalog and downloads buckets alone, and its one CloudFront
distribution is the stack's.

**staging, its first release (launch checklist, steps 4 to 9)**, on 2026-10-15 (UTC). From a
laptop with the `prequal-main` profile, `npm run diff -- -c env=staging` showed every resource new
(153 resources and 14 outputs, nothing changed or replaced, and no stack, table, user pool, role or
log group of staging's name in the account before it), then:

```sh
cd infra
export CDK_DEPLOY_ACCOUNT=976033325938 CDK_DEPLOY_REGION=us-east-1
npx cdk deploy -c env=staging --outputs-file cdk-outputs/staging.json --require-approval never
node scripts/appConfig.ts staging     # config/backend.json's staging entry, committed
```

`GET /health` answered 200 `{"status":"ok","environment":"staging","version":"0.1.0"}`, and `GET /me`
and `POST /terms` without a token 401. Its downloads are `https://dzbvmexl5638v.cloudfront.net`.

- **Step 5, Stripe**: not done. Staging has no Stripe key yet (`prequal-checker/staging/stripe-secret-key`
  doesn't exist; still none on 2026-10-15, after the plans' change). The deploy needs no key: only the
  billing routes and the webhook read it, as they run, so only they wait on it.
- **Step 6**: the Deploy staging workflow ran from master (no changes to the stack): it published the
  terms, privacy and billing pages and staging's first catalog (`20261015T014225Z-adc767625eab`:
  1017 sites, 0.90 MB), and warned that `config/backend.json`'s staging entry wasn't on master yet.
- **Step 7**: the Release the app workflow refused, as master had no staging entry yet ("has no
  downloadsUrl"), so release 1.0.0 was published from the Mac with that entry, the same app master
  builds once it merges: `PQ_ENV=staging npm run release -- --dry-run`, then `-- --skip-build`.
  `https://dzbvmexl5638v.cloudfront.net/releases/OneProfile-latest-win-x64.exe` and
  `-mac-universal.dmg` answer, and the disk image downloaded matches its feed's SHA-512.
- **Step 8**: `owner toniojbusiness@gmail.com --invite` (its address already verified in SES) made
  the owner's staging account, in `owners`; Cognito emailed it a temporary password.
- **Step 9**, on the Mac, with one test account made for it (an administrator's `admin-create-user`
  on a mail.tm address verified in SES, a test Pro subscription and 3 computers from the admin
  script) and deleted after with its 7 items, SES identity and mailbox. The app's own services
  (`Backend`, one userData folder a computer): signed out, no sites; it signed in, accepted the
  terms, and each new computer was added with its emailed code; the first held the session (its
  `LEASE` in the table) and loaded the catalog's 1017 sites; the second was refused the session and
  given no sites, took it over with its emailed code, and loaded them; the first was then told it
  was taken over, and took the session back once the second quit. The release's own Mac app,
  installed from the downloaded disk image and run in its own home folders with a mock keychain,
  said to sign in to load the sites, signed in, asked for its emailed code, and with it listed 12
  prequalifications, 999 sign-ups (812 simple) and 6 quotes, "Connected · staging 0.1.0", holding
  the session; quit, its lease was gone. The Windows checklist (windows.md) waits for a PC.

**dev, no emails but a forgotten password's**, on 2026-10-15 (UTC), from the branch rebased onto
master: the user pool updated in place (its pre sign-up trigger added, the invite's message
template gone), the `preSignUp` function added, the device, session and tester functions' SES
grants, sender and fingerprint-secret reads removed; nothing replaced or removed. End to end
against it, with six test accounts on mail.tm addresses (none verified in SES) deleted after with
every item and record they made and their mailboxes:

- The app's own services (`Backend`, one userData folder a computer): sign-up refused, in the app's
  words, for `example.com` (its null MX), a domain that doesn't exist, and `sam..x@gmail.com`
  (Cognito's own check); a good address signed up and was signed in at once, its terms accepted,
  on its Pro trial, with no email. Its first computer and a second were added at once, a third
  refused for the plan's 2; the second took the session over with no code, the first was told and
  took it back. A forgotten password's code came from `no-reply@verificationemail.com`, the only
  email any account got, and changed the password. An owner (`owner <email>`) invited a tester: the
  answer showed the temporary password once, nothing reached the tester's mailbox, and the tester's
  first sign-in with it asked for their own, then was `TESTER` with its computer added. The
  trigger's log said only why it refused (`reason`), never an address.
- The app itself, on the Mac in its own home folders with a mock keychain: **Create account** with
  `sam@example.com` said "That email's domain doesn't take email"; with a mail.tm address it signed
  in at once. As the owner, the Admin view's invite showed the new tester's temporary password with
  **Copy** (the clipboard then held it) and **Done**, which closed it; inviting again one never
  signed in said their first password stands. The admin script's `temporary-password` gave that
  tester a new one, its first sign-in took it, and asked again once signed in, it refused.

**dev, OneProfile Pro and Run**, on 2026-10-15 (UTC), from the branch rebased onto master, with
`npm run diff -- -c env=dev` read first (its first read, before #34 merged, would have removed that
branch's pre sign-up trigger, so it waited for the merge): `POST /runs`, its function, role, log
group, route and integration new; the functions' code updated in place and the portal's role down
to `Query`; nothing replaced or removed. `npm run stripe -- --env dev setup` then made the meter
`oneprofile_run`, the product `oneprofile-run` (its unit "run") and the price
`oneprofile-run-per-run` ($9.99, metered on it), archived Starter's product and price, made the
`manage` portal settings and turned off `no-downgrade`. The other, `all-plans`, was the account's
default, which Stripe won't turn off (`You cannot set active: false on your default
PortalConfiguration`), so the script makes the default as `manage` is and no longer the app's; and
turning plan moves off needs the old products cleared from the settings, as Stripe checks them
(Starter's archived price refused). Run again, it changed nothing but the portal settings, which it
always sends.

End to end, with three test accounts (`admin-create-user`) deleted after with every item they made
(their `USER#` and `RUNS#` partitions, trial claims, webhook events), their Stripe customers and
test clocks, through the app's own services (`Backend`: the sign-in, the device and session,
`SubscriptionService`, `UpgradeService`, `RunService`; Stripe's pages driven in a browser):

- On a trial, a run was `not_metered`. **OneProfile Pro** and **OneProfile Run** each opened
  Checkout (Run's with nothing due now) and, paid with 4242, turned `GET /me` `ACTIVE`, Run's with
  `usage` 0 runs at 999 cents.
- On Run, on a test clock: a YOLO start of one profile billed (`new_run`, 1 run); the same run id
  again answered the same and Stripe counted it once; another YOLO start of that profile and a
  site run alone, in the pass's day, were `retry`; a second profile's YOLO start billed (2 runs).
  Stripe's upcoming invoice said "2 run × OneProfile Run", $19.98; the clock moved past the month's
  end invoiced and paid $19.98, and `GET /me` counted the new period from 0.
- Pro to Run: **Switch to Run** opened a Checkout for Run, paid; the webhook wrote Run and ended Pro
  (`replaced subscription ended`), Pro's unused month on a closing invoice of -$59.95 (a draft that
  Stripe finalizes within the hour, to the customer's balance). Run to Pro, the same: Pro written,
  Run ended with its 1 run so far invoiced, $9.99. A switch's old subscription's own ending logged
  an error that it wasn't ("subscription status unknown" for `canceled`): fixed, and deployed again.
- Run's portal shows "Price varies with usage" and offers no plan move; **Cancel subscription**
  there gave `CANCELLED`, on until the period's end, and a run then still billed. On a test clock,
  Pro's renewal with a failing card gave `PAST_DUE` with 3 days' grace. A clock past a cancelled
  Run's end leaves its access to the real clock (the item's end is the clock's time, ahead), so
  that a Run account then starts none (`403 account_expired`) is held by the tests.

Each alarm topic's email subscription, dev's and staging's, still waits on its confirmation
(step 2).

**dev, a password reset signs out every computer**, on 2026-10-15 (UTC), from `fm/pq-qa-pass2`
rebased on master: the diff added the `postConfirmation` function, its role, policies and log
group, and the user pool's `PostConfirmation` trigger (an in-place change of its `LambdaConfig`,
nothing replaced), and updated every function's code (the token check). Checked with a throwaway
account on two installations: one signed in, the other reset the password with the emailed code;
the trigger logged `password reset: every computer signed out` and wrote `signedOutAt`, and the
signed-in one was signed out 78 s later with the reset notice; both signed in again with the new
password. The account, its items and its mailbox were deleted after.

**staging, up to master and release 1.1.0**, on 2026-10-15 (UTC). `npm run diff -- -c env=staging`
from a laptop, read first, added the pre sign-up and post confirmation triggers (their functions,
roles, policies and log groups), `POST /runs` and its function, and the sign-out policy; updated in
place the user pool (its invite template gone, the two triggers in its `LambdaConfig`), the stage
(the billing routes' throttles), every function's code and four policies; nothing replaced or
removed. Then the Deploy staging workflow from master deployed it and published the terms, privacy
and billing pages and the catalog `20261015T082957Z-2e48a7505dae` (1055 sites). `package.json`'s
version went to 1.1.0 (#43), and the Release the app workflow published it:
`https://dzbvmexl5638v.cloudfront.net/releases/OneProfile-latest-mac-universal.dmg` and
`-win-x64.exe`, both feeds naming 1.1.0.

- **Stripe**: still no `prequal-checker/staging/stripe-secret-key`, so staging's billing waits on
  its sandbox (launch checklist, step 5): **OneProfile Pro** and **OneProfile Run** say "Stripe's
  page couldn't be opened", and the checkout function logs the missing secret.
- **On the Mac**, the release's own app installed from the downloaded disk image (its SHA-512 the
  feed's), two installations each in its own home folders with a mock keychain, and one throwaway
  account (a mail.tm address) deleted after with its 6 items and mailbox. It opened to the sign-in
  screen; **Create account** signed up and in at once, with no code, on its Pro trial with both
  plan buttons; the first computer was added at once, held the session (its `LEASE`) and loaded
  the catalog's 1055 sites (34 prequalifications, 1015 sign-ups, 826 simple, 6 quotes). A profile
  saved there was exported with a passphrase (the file holds none of its details in the clear).
  The second computer was added at once (2 of 2), refused the session and given no sites, took it
  over and loaded them, and the first said OneProfile moved to another computer. There **Import**
  refused a wrong passphrase, importing nothing, and with the right one replaced the empty profile
  with the exported one. The second quit, its lease went, the first took the session back, and
  quit, its lease went too. (The save and open dialogs were answered from the main process's
  inspector, as nothing else can click them.)

**staging, payments with Stripe (launch checklist, step 5)**, on 2026-10-15 (UTC). The captain made
staging's sandbox ("OneProfile staging") and put its test key in
`prequal-checker/staging/stripe-secret-key`. From a laptop with the `prequal-main` profile,
`npm run stripe -- --env staging setup --dry-run` said test mode and staging's API, with all of it
to make; then `npm run stripe -- --env staging setup` made the meter `oneprofile_run`, the products
`oneprofile-pro` and `oneprofile-run`, the prices `oneprofile-pro-monthly` ($59.95 a month) and
`oneprofile-run-per-run` ($9.99 a run, metered), the `manage` portal settings (the sandbox's
default, with no plan moves) and the webhook endpoint for staging's `/webhooks/stripe`, whose
signing secret it put in the stack's `PaymentWebhookSecret`. Run again, it changed nothing but the
portal settings, which it always sends. The billing pages were already published (step 6).

End to end, with two test accounts (`admin-create-user`) deleted after with every item they made
(their `USER#` and `RUNS#` partitions, trial claims, webhook events) and their Stripe customers,
through the app's own services (`Backend`: the sign-in, the device and session,
`SubscriptionService`, `UpgradeService`, `RunService`; Stripe's Checkout driven in a browser):

- **OneProfile Pro** and **OneProfile Run** each opened Checkout and, paid with 4242 4242 4242 4242,
  turned `GET /me` `ACTIVE` through the webhook within seconds, Run's with `usage` 0 runs at 999
  cents.
- On Run, a YOLO start billed (`new_run`, 1 run; `POST /runs`' log said `run billed` once); the same
  run id again answered the same, and another YOLO start of that profile the same day was `retry`.
  **Billing > Meters** summed 1 for the customer, and the upcoming invoice said "1 run × OneProfile
  Run", $9.99.
- A forged signature, a real one 10 minutes old (a replay) and none were each answered `400
  signature_invalid`.

**dev and staging, the GitHub roles bound to master**, on 2026-10-15 (UTC), from
`fm/pq-security-decisions` (master `1d5610d9` with this change), with each diff read first: the
deployer's and the catalog publisher's trust gained the `ref` condition (`refs/heads/master`), the
deployer lost the downloads bucket's `releases/*`, and the releaser role and its policy were added,
with the `ReleaserRoleArn` output; nothing else, nothing replaced or removed. From a branch, in the
GitHub environment dev, STS refused each of dev's three roles (AccessDenied); the Deploy dev
workflow then ran from master and took the deployer (and deployed master, so dev's roles were
master's again until the change merged). A Deploy dev run of #51 that started during the laptop's
deploy failed on the stack being mid-update; the run from master just after deployed it.

**dev, the free trial as 30 sign-ups**, on 2026-10-15 (UTC), with the diff read first under the
dev lock: the `trialSignups` function and its `POST /trial/signups` route added, every other
function's code updated in place, nothing replaced or removed. End to end, with two test accounts
(`admin-create-user`, on one computer's machine key) deleted after with every item they made,
through the app's own services (`Backend`: the sign-in, the device and session,
`SubscriptionService`, `RunService`, `AccessGate`), no site loaded:

- A new account's `GET /me` was `TRIAL`, 30 of 30 sign-ups left, `maxProfiles` 1, no end; the gate
  opened on it.
- A first sign-up took one (29 left); the same site again took none; another profile was refused
  (`trial_one_profile`). The 30th took the last (`usedUpAt` set); a 31st site was refused
  (`trial_signups_used`), a site taken before still ran. With none left the account was still let
  in, the gate open while a site ran and showing the plan choice once none did.
- Its `usedUpAt` moved an hour back, `GET /me` said `EXPIRED`, `trial_ended`, and sign-ups were
  refused (`account_expired`). The `TRIAL` held 30 of 30 and one profile's code, with 30
  `TRIALSIGNUP#` items in its runs partition. A test Pro subscription (the admin script) let it in
  again, its sign-ups `not_trial`.
- The second account on the same computer got no trial (`trial_used_on_this_computer`) and the plan
  choice.
- Set back to 28 taken, four new sites at once: two taken, two refused, the count 30.
- Asked faster than dev's 5 requests a second, the API answered `429`: the app now says a run or a
  sign-up again after a wait on a 429, as on a 5xx.

**dev, OneProfile Run charged as each run starts**, on 2026-10-15 (UTC), from the branch rebased
onto master, with the diff read first under the dev lock: the `runsBegin`, `runsRefund` and
`runsSweep` functions, their two routes, the hourly rule and the sweep's alarm added, every other
function's code updated in place, nothing replaced or removed. Then `npm run stripe -- --env dev
setup`: Run's product updated, its metered price `oneprofile-run-per-run` archived, the meter
`oneprofile_run` deactivated (no subscription was left on it). The same for staging's sandbox
(`--env staging`, its stack not deployed): its metered price archived and its meter off, none on
it either. End to end in dev's test mode, with four test accounts (`admin-create-user`) deleted
after with every item they made (their `USER#`, `RUNS#` and `OPENRUNS` items), their Stripe
customers and the test clock, through the app's own services (`Backend`: the sign-in, the device
and session, `UpgradeService`, `RunService`; Stripe's Checkout and portal driven in a browser), no
site loaded:

- **Run** opened Checkout in setup mode ("Nothing is charged now. OneProfile Run charges this card
  $19.95 per profile each time you start a run, before the run starts."; cards and Apple Pay, no
  Link); saved with 4242 4242 4242 4242, the webhook made it the customer's default and `GET /me`
  said `ACTIVE`, Run, 0 runs, within seconds. Stripe first refused setup mode while Managed
  Payments was on by default: every Checkout now turns it off.
- A YOLO start was charged $19.95 (one PaymentIntent, its receipt to the account's email); the same
  run id said again, and twice at once, answered the same with no other payment; its begin counted
  it (1 run). Another YOLO start of that profile within the day was a `retry`, charged nothing; a
  site alone of another profile was a new charge. Stripe held two payments.
- A charged run the app said failed to start was refunded at once (`start_failed`, the app's words
  kept); a charged run never begun, its `OPENRUNS` item moved a day back (the clock simulated),
  was refunded by the sweep (`aws lambda invoke`: `{"settled":{"refunded":1}}`, `never_began`),
  then refused its begin and its start (`run_refunded`).
- 4000 0000 0000 0002 was refused at saving ("Your card was declined"), the account left as it was.
  With 4242 saved and then a card whose charges fail (4000 0000 0000 0341) the default, as a locked
  card would be, a run was refused (`402 payment_declined`, "Your card was declined"), nothing
  charged, the payment problem Update card; in the portal (from **Update card**) 4242 made the
  default, the next run was charged.
- 4000 0025 0000 3155 asked for 3-D Secure at saving (completed on Stripe's test page) and then
  paid a run off-session. With 4000 0027 6000 3184 (3-D Secure on every payment) the default, a run
  was `402 payment_needs_authentication`, the off-session payment cancelled; Stripe's page for the
  run, paid through 3-D Secure, then the same run id started again was charged on that payment, its
  card made the default.
- **Pro to Run**, on a test clock: Pro paid ($59.95), then Run's checkout saved the card and the
  webhook set Pro to end at its period's end (`oneprofile_run_from`); `GET /me` said `CANCELLED`,
  `followedBy` run, runs not charged. The clock past the period's end: Pro `canceled` at it, Run's
  item written, one invoice in all and a balance of 0 (nothing prorated or refunded), and the next
  run charged on the saved card. **Run to Pro**: Pro's checkout, paid, took Run's place; runs not
  charged.
- No function logged an error but the first setup checkout's, before the fix.

**dev, the final pass before launch**, on 2026-10-16 (UTC), against dev as GitHub Actions deployed
it from master (#67), nothing deployed by hand. Dev's Stripe sandbox had no OneProfile Business
product yet, so the first Business invite answered `500` (`No such product: 'oneprofile-business'`)
after making the account: `npm run stripe -- --env dev setup` (dry run first) made the product and
updated the portal settings, and `npm run admin -- temporary-password` gave that account the
password its failed invite never showed. Staging's sandbox, set up before Business, needs the same
before it is used there. Then, end to end in test mode, through isolated copies of the app (each its
own computer, every site's host unresolvable or pointed at a local fixture, so no site was reached),
with five throwaway accounts deleted after with every item they made, their Stripe customers, the
Business price (archived) and their mailboxes:

- **Sign-up and the trial**: an account made in the app, 30 of 30 sign-ups; 30 taken (by the app's
  own services, no site loaded), the 31st refused (`trial_signups_used`), "Its last sign-ups are
  finishing", then, its last one's hour moved back (the clock simulated), "Your free trial is over".
  The Account card kept the count of its first answer while another computer took sign-ups: it now
  shows any `GET /me` answer that changed it, the access gate's every half hour among them.
- **Pro** checkout paid with 4242, `Pro plan · renews Nov 15`. **Run**: the card saved in setup
  mode, a run from the app charged $19.95 (one PaymentIntent, its receipt to the account's email),
  "1 run this month · $19.95 charged".
- **Business**: invited from the owner's Admin view at $249.00 a month with a note, the plan screen
  offering OneProfile Business alone, its checkout paid; two computers signed in and ran a site at
  once, neither asked to give the session up, both still in use after a renewal. **Tester**: invited
  with a last day, "Pro tester · through Oct 20".
- **Profile limits** (Pro, 2 people): at 2 saved profiles New blank profile and New copy disabled,
  with the note; a profile edited into a third person refused its run before any site loaded ("isn't
  covered", Replace this person); replaced, "swapped in, 1 swap left".
- **Move to a new computer**: both profiles exported, imported on another computer (its empty profile
  replaced), and its run claimed as the same person (2 of 2).
- **Update required**: `min-version 1.2.3 --force` (dev's feeds offer 1.0.1) under the dev lock, the
  owner's app showed the screen within a minute, Update now opened the Mac installer (200), and
  `--clear` took the screen away within two minutes.
- **Bot check**: a test YOLO of three sign-ups pointed at a local fixture, two showing Cloudflare's
  block page: both skipped ("bot check"), 6 s before the next, the third failed as it should.

**prod, its first release (launch checklist, steps 10 to 15)**, on 2026-10-16 (UTC), from master
`3648a170` (#67), with the `prequal-main` profile:

- **Step 10**: `npm run diff -- -c env=prod` showed every resource new (215 resources and 15 outputs,
  nothing changed or replaced), and no stack, table, user pool, secret, bucket, role, log group, key
  alias or topic of prod's name in the account before it. A laptop's `cdk deploy` of prod is refused
  to the agents by the captain's own Claude Code settings, so the captain ran it in a Terminal:
  `npx cdk deploy -c env=prod --outputs-file cdk-outputs/prod.json --require-approval never`, then
  `node scripts/appConfig.ts prod` wrote `config/backend.json`'s prod entry (#68). `GET /health`
  answered 200 `{"status":"ok","environment":"prod",...}`, and `GET /me` and `POST /terms` without a
  token 401. Its API is `https://yn94312i6j.execute-api.us-east-1.amazonaws.com`, its downloads
  `https://d1szvn61jilevt.cloudfront.net`.
- **Step 12, from the Mac** (the Deploy prod workflow is refused to the agents by the same setting):
  `PQ_ENV=prod npm run legal` (final documents, version 2026-10), `npm run billing-pages`, and
  `npm run catalog`: `20261016T015625Z-247255975447`, 1459 sites, in the catalog bucket (`GET /sites`
  hands it out).
- **Step 14**: `owner toniojbusiness@gmail.com --invite --yes` made the owner's prod account, in
  `owners`; its temporary password went to a file on the captain's Desktop (mode 600), never printed.
- **Step 11, Stripe in test mode**: prod uses the captain's main Stripe account. The captain put its
  test-mode key in `prequal-checker/prod/stripe-secret-key`. The setup's dry run on the empty account
  stopped at "No such product: 'oneprofile-run'" (it listed Run's prices before the product
  existed): fixed. Then `npm run stripe -- --env prod setup --yes` made the products `oneprofile-pro`,
  `oneprofile-run` and `oneprofile-business`, the price `oneprofile-pro-monthly` ($59.95 a month),
  the `manage` portal settings and the webhook endpoint for prod's `/webhooks/stripe`, its signing
  secret in the stack's; run again, it found all of it as it should be.
- **Step 15**, end to end in test mode, with four throwaway accounts (`admin-create-user`, and one a
  throwaway owner invited) deleted after with their 30 items, 4 audit records, 9 webhook records and
  3 Stripe customers, the Business test price archived, through the app's own services (`Backend`:
  the sign-in, the device and session, `UpgradeService`, `RunService`, `ProfileService`,
  `BusinessService`; Stripe's Checkout driven in a browser): **OneProfile Pro** paid with 4242 turned
  `GET /me` `ACTIVE` ($59.95 in **Payments**); **OneProfile Run** saved the card (nothing charged),
  `ACTIVE`, 0 runs at 1995 cents, and a YOLO run of a claimed person was charged $19.95 (one
  PaymentIntent), begun and counted 1 run, the same run id again charging nothing more; a throwaway
  owner's **Business** invite at $1.00 a month left the account `EXPIRED`, `business_invited`, until
  its Checkout was paid, then `ACTIVE`, holding a session of its own; ended (`now`) from the owner's
  panel, `CANCELLED`. Unsigned and forged webhook deliveries were `400 signature_invalid`, and no
  function logged an error. Pro's and Business's Checkout offered the account's other payment
  methods too (Link, Cash App Pay, Klarna, bank, Amazon Pay); Run's only card and Apple Pay.
- **Step 13, release 1.2.3** (#70: master with #64 to #69; 1.2.2 was master's version before them,
  never published). The Release the app workflow published it to dev and staging; prod's run
  stopped at "Couldn't read the published latest.yml ... (403)": the releaser couldn't list the
  bucket, so the missing first feed wasn't a 404 (fixed, #71, at each environment's next deploy).
  Prod's went out from the Mac with the same build of master: `PQ_ENV=prod npm run release --
  --dry-run`, then `-- --skip-build`. Each environment's `latest.yml` and `latest-mac.yml` name
  1.2.3 and its installers answer; prod's downloaded installer and disk image match their feeds'
  SHA-512. The links to give customers:
  `https://d1szvn61jilevt.cloudfront.net/releases/OneProfile-latest-win-x64.exe` and
  `https://d1szvn61jilevt.cloudfront.net/releases/OneProfile-latest-mac-universal.dmg`.
- **The minimum app version**: `min-version 1.2.3` in dev, staging and prod (`--yes`). Staging's
  backend predated it (#65), so the Deploy staging workflow ran from master first. Each `/health`
  says `minimumAppVersion` 1.2.3; a throwaway account signed in through the app's services as 1.2.2
  was refused `426 update_required` (minimum 1.2.3) in prod and staging, and as 1.2.3 served. Both
  accounts were deleted after.
- **Pro at $199 and Run at $50, any number of profiles but a tester's** (dev, 2026-10-16, deployed
  from the branch under the dev lock, the diff only the functions' code): the Stripe setup's dry run
  said, then made, the price `oneprofile-pro-monthly-199` ($199 a month) and archived the $59.95 one
  (`oneprofile-pro-monthly`), the products' descriptions updated; `plan pro --max-profiles none`
  set `PLAN#pro`'s 2 people to none (`plan run` and `plan business` were none already). Two
  throwaway accounts through the app's services: one's trial said `maxProfiles` null, then Pro's
  Checkout said "$199.00 per month" and "2 computers and any number of profiles, billed monthly",
  paid with 4242: `GET /me` `ACTIVE` Pro, its subscription on `oneprofile-pro-monthly-199`, an
  invoice of 19900 cents paid. The other saved a card for Run (the page: "charges this card $50 per
  profile each time you start a run"), claimed a made-up person and started a YOLO run: `new_run`,
  `amountCents` 5000, one PaymentIntent of 5000 succeeded, and `usage` 1 run at 5000. Both
  accounts, their items, Stripe customers and webhook records were deleted after.
- **Step 16, live mode**, on 2026-10-16 (UTC), the captain's word given ("im reayd for active live so
  set it"), after 1.2.4 (Pro $199 a month, Run $50 a run, #73 and #74): firstmate put the captain's
  restricted live key (`rk_live_`, the same account as the test key, `acct_1UQI2IPgiD6HVnyP`) in
  `prequal-checker/prod/stripe-secret-key`. Each permission the setup and the functions use was
  probed with the key first, changing nothing (a read lists one object; a write is asked of an
  object that doesn't exist, which a key without the permission is refused before Stripe looks it
  up): Customers, Payment Methods, PaymentIntents, SetupIntents, Refunds, Checkout Sessions, the
  customer portal's sessions and settings, Prices, Products, Subscriptions, Webhook Endpoints and
  Billing Meters, each read and write, all there. `npm run stripe -- --env prod setup --live
  --dry-run` would only create; then `setup --live --yes` made live mode's products
  (`oneprofile-pro`, `oneprofile-run`, `oneprofile-business`), the price `oneprofile-pro-monthly-199`
  ($199 a month), the `manage` portal settings and the live webhook endpoint for prod's
  `/webhooks/stripe` (`we_1UR2uVPgiD6HVnyPUBFei3li`, enabled, 7 events), whose signing secret it put
  in the stack's `PaymentWebhookSecret` (changed 04:38 UTC); run again, it found all of it as it
  should be. A throwaway account signed in through the app's services as 1.2.4 (the minimum then)
  had `GET /me` `TRIAL`; **OneProfile Pro** opened a live Checkout (`cs_live_`, subscription mode,
  $199) and **OneProfile Run** one in setup mode ("Nothing is charged now. OneProfile Run charges this
  card $50 per profile each time you start a run, before the run starts.", no Sandbox badge), Pro's
  expired as Run's opened. Nothing was paid: Run's session was expired, the live customer deleted,
  and the account with its 5 items.
- **Promo codes and referrals** (dev, 2026-10-16, deployed from the branch under the dev lock, the
  diff only additions: the five Rewards functions and their routes, the functions' code, the begin's
  and the webhook's grants; master's Deploy dev workflow redeployed master over it twice meanwhile,
  so it was deployed again after each): the Stripe setup added `invoice.created` to the webhook
  endpoint's events, and `npm run billing-pages` published `billing/refer.html`. Four throwaway
  accounts through the app's services: a throwaway owner made `E2E-FIRST20` (20% off, once) and
  `E2E-TEN3` ($10 off, 3 months, 5 at most) in the Promotions routes, which a customer's account was
  refused (`owner_required`). One account's `GET /me` gave its referral code and link; another, on
  its own computer, entered that code (`PENDING`); a third, on the first one's computer, was
  refused (`referral_same_computer`). The first, on Run (4242), redeemed `E2E-FIRST20`: its run was
  charged $40 (one PaymentIntent of 4000). The referred one saved a card for Run (5555) and its first
  run was charged $50 and begun: the referral `CREDITED`, the friend's credits 5000; the friend's next
  run was charged $0.50 (a PaymentIntent of 50), 4950 of credit taken, and the month's line said
  $90.50 charged. Pro's Checkout offered **Add promotion code**: `E2E-FIRST20` made it "$159.20, 20%
  off for a month", and the invoice paid was 15920. That account's credits (put at 5000) went on a
  drafted subscription invoice of $25 through `invoice.created`: a balance transaction of -2500, the
  invoice finalized with nothing due, 2500 left. `E2E-TEN3` ended was refused (`promotion_ended`).
  No function logged an error; the sweep settled nothing. The accounts, their items, Stripe
  customers, the codes' coupons and the webhook records were deleted after.
- **A Mac's own updates** (dev, 2026-10-17, from the branch on the Mac with the deployer's
  credentials; no stack deployed): `npm run release -- --version 1.2.8-test.1`, then `-test.2`,
  `-test.4` and `-test.5`, each signed with dev's catalog key (`<zip>.sig`, its statement checked
  with the app's own check), dev's Mac feed left at 1.2.8-test.5 (below 1.2.8). Each copy ran in a
  folder of its own with a home of its own and a mock keychain, opened through LaunchServices
  (`open --env HOME=...`). A test.1 copy, from dev's disk image downloaded and quarantined as a
  browser does it, then allowed once (its quarantine flag cleared, as **Open Anyway** does),
  downloaded test.2 10 seconds after its start, checked it in 12 s and staged it with no quarantine
  flag; Restart to update had it quit, swapped in and opened as test.2 within a second, with the
  same arguments, and macOS's check of the launch (syspolicyd's scan) let it run without a
  prompt; so did opening it again through LaunchServices. A test.3 made by hand (test.2's app with a
  file added, its feed's SHA-512 made to match, and test.2's signature beside it), as whoever could
  write the bucket but not sign would publish it, was downloaded and refused ("its signature is of
  another file"), the copy staying test.2 and offering the download with that line; the feed was
  put back. Quitting a test.2 copy after it downloaded test.5 installed it with nothing opened; it
  opened as test.5. A test.4 copy signed out, its process's GET /health answering a minimum of
  1.2.9, showed Update required over the sign-in screen; **Update now** said "Downloading the
  update..." and restarted it as test.5, which dev serves. A test.4 copy in a folder it couldn't
  write, and one run from the mounted disk image, offered test.5 to download with "It can't install
  itself: this account can't change ..." and "... while OneProfile runs from its disk image: drag
  OneProfile to Applications, then open it there."
- **Pro yearly at $699** (dev, 2026-10-18, deployed from the branch under the dev lock, the diff
  only the functions' code; master's Deploy dev redeployed master over it once, so it was deployed
  again): the Stripe setup made the price `oneprofile-pro-yearly-699` ($699 a year), updated Pro's
  product description ("billed monthly or yearly") and the `manage` portal settings (Pro between its
  two prices, `always_invoice`). Two throwaway accounts through the app's services: one's
  **OneProfile Pro yearly** opened Checkout saying "$699.00 per year" ("$58.25 / month billed
  annually"), paid with 4242: `GET /me` `ACTIVE` Pro, `interval` `year`, renewing a year on.
  **Switch to monthly** opened the portal's confirmation (credit of the unused year −$699.00,
  $199.00 charged, $500.00 left on the balance, $0.00 due); confirmed, Stripe's subscription moved
  to `oneprofile-pro-monthly-199` and `GET /me` said `interval` `month`, renewing in a month.
  **Switch to yearly** then charged $500.03 less the $500.02 balance and moved it back (`year`).
  Manage's portal page offered the same move (Monthly, Yearly). The other, on a test clock: its
  yearly renewal a year on was invoiced $699 and paid, `GET /me` renewing a year later; with a card
  that fails, the next year's renewal made it `PAST_DUE` with 3 days' grace, as a monthly one;
  paid, `ACTIVE`; cancelled, `CANCELLED` until the year's end. Both accounts, their items and
  Stripe customers were deleted after.
- **Paying the difference to yearly** (dev, 2026-10-18, deployed from the branch under the dev
  lock, the diff adding `billingSwitch` and its route, the rest the functions' code). Before it, 10
  days into a month the move to yearly charged $545.04 ($679.85, the yearly price prorated to the
  first month's billing day, less $134.81), the year ending on that day 355 days on. The Stripe setup
  then updated the `manage` portal settings (`billing_cycle_anchor: now`). A throwaway account on a
  test clock, Pro monthly on 4242, 10 days on: `GET /billing/switch` quoted `dueCents` 56419
  (`priceCents` 69900, `unusedCents` 13481), renewing a year from the move; the app's **Switch to
  yearly** opened the portal's confirmation saying "Amount due today $564.19" (a prorated credit of
  −$134.81 and $699.00), yearly from that day a year on. Confirmed: one invoice, $564.19 paid, the
  subscription's period from the move to a year on, and `GET /me` `ACTIVE`, allowed, at every ask
  each second through it, `interval` `year` within 7 seconds. 30 days on, the quote back to monthly
  was `creditCents` 44255 (`unusedCents` 64155, `priceCents` 19900, `dueCents` 0), and Manage's
  portal page, Update subscription, Monthly, showed the same: −$641.55, $199.00, $442.55 to the
  balance, $0.00 due, monthly from that day a month on; confirmed, `GET /me` `month` within 4
  seconds, never not allowed, and the balance −$442.55. Its first monthly renewal a month on was
  paid from the balance ($0 charged, $243.55 left). No other invoice: the first month's renewal date
  passed with nothing charged. The account, its items and its Stripe customer were deleted after.

- **The phone companion** (dev, 2026-10-18, deployed from the branch under the dev lock three
  times, master's Deploy dev redeploying master over it between; each diff adding the relay, its
  stage, the phone functions and roles, the phone app's client and the `PhoneJwt` authorizer, and
  changing only the HTTP API's CORS, the data-rights functions and the deployer's policy): `PQ_ENV=dev
  npm run phone-app` published the phone app to `https://ds8hgu56nq2pu.cloudfront.net/phone/`. The
  first deploy failed on the relay stage's access log ("CloudWatch Logs role ARN must be set in
  account settings": a WebSocket stage's log needs the account's API Gateway role, which no stack
  sets), so the stage has none. A phone-sized Chrome (412 by 915, Android's user agent, touch) and
  the desktop app on a scratch home, with a local stand-in of a sign-up site that emails a code,
  through four throwaway accounts: paired by the QR code's link (BarcodeDetector read the QR code
  back as that address) and by the code typed; Everything and Quotes YOLO runs and a scheduled
  run started from the phone, watched, and stopped; an emailed code typed on the phone, in a YOLO
  run's wait and in a site run's hand-off (the stand-in got it); a site at a CAPTCHA skipped from
  the phone; a site question answered and saved to the profile; "YOLO run finished" pushed through
  FCM to the phone's service worker; remote control off; unpaired from the phone and from the
  computer, each told the other at once and left only rate counters. Deleting the account in the
  app told the phone at once ("This OneProfile account was deleted.") and left nothing of it
  (`accountDelete` logged `relayEnded: 2`). Each account was deleted in the app after; the third's
  phone items by hand, as master's code, which dev ran by then, doesn't know them.

The bootstrap is done for 976033325938 in us-east-1. (A
first trial of dev in another of the captain's accounts was deleted with its bootstrap stack; nothing
of the backend is left there.)

## A new laptop, in short

1. Install Node.js, Git and the AWS CLI (section 1).
2. Clone the repository and `npm ci` its three folders (section 2).
3. `aws configure sso --profile prequal-main` and `aws sso login --profile prequal-main` (section 3).
4. Deploy (section 5). The bootstrap is already done for the account and region.
