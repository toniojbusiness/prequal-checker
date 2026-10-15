# Deploying the backend

How to set up a computer to deploy the backend, deploy each environment, check it, roll it back,
publish a release of the app (section 12) and the terms of service and privacy policy (section 13),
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

(Dev and staging are deployed: see "Deployed so far" at the end.) Once an environment is deployed, GitHub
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
`replace` on the user pool (`UserPool`), its app client, the table (`Table`), the secret or the
downloads bucket (`DownloadsBucket`, which customers' apps update from).
A replaced user pool is a new, empty one, and passwords can't be moved: stop and ask before
deploying any change that replaces it (aws-architecture.md, "Changes that would destroy data").

A first deploy takes a few minutes. Its outputs:

| Output | What it is |
| --- | --- |
| `ApiUrl` | The API's base URL |
| `UserPoolId`, `UserPoolClientId`, `Region` | What the app signs in with (Phase 3): public, not secrets |
| `TableName` | The DynamoDB table |
| `PaymentWebhookSecretArn` | The secret Stripe's webhook signing secret goes in (section 9) |
| `StripeSecretKeyName` | Where in Secrets Manager the owner puts the environment's Stripe key (section 9) |
| `DownloadsUrl` | Where the installers and update feeds are downloaded from: the CloudFront distribution's own domain (in `config/backend.json`) |
| `DownloadsBucketName` | The bucket a release uploads them to (section 12) |
| `CatalogBucketName`, `CatalogKeyArn` | The site catalog's bucket and its signing key (section 16); the key's public key goes in `config/backend.json` |
| `CatalogPublisherRoleArn` | The role GitHub Actions signs and uploads the catalog with (section 16) |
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

Signing in is checked from the app (`npm start`): **Create account** on the Account card, the
emailed code, then **Sign in**. In dev an administrator can confirm a test account without its
code (`aws cognito-idp admin-confirm-sign-up --user-pool-id <UserPoolId> --username <email>`), and
delete it after (`admin-delete-user`).

The functions' logs are in CloudWatch, `/aws/lambda/prequal-checker-<env>-health`, `-me`, `-terms`,
`-devicesRegister`, `-devicesList`, `-devicesRemove`, `-sessionsLease`, `-sessionsRelease`, `-profilesClaim`, `-billingCheckout`,
`-billingPortal` and `-stripeWebhook`;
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
Windows installer and zip for trying on a PC; only a release's build checks for updates.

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
| `infra/` | `npm run destroy:dev` | Empties dev's downloads and catalog buckets, then deletes the dev stack and its data |
| `infra/` | `npm run app-config -- <env>` | Writes the environment's entry in `config/backend.json` from `cdk-outputs/<env>.json`, and the catalog key's public key from KMS |
| `infra/` | `node scripts/changeSet.ts check\|execute <env> <name>` | GitHub Actions' deploy: lists a change set, refusing one that replaces or removes the environment's data, and runs it (section 15) |
| root | `npm test` | The app's tests, the API layer's and the updater's included |
| root | `npm run release` | Builds the customer app's installers for `PQ_ENV`, refusing one with a site in it, and publishes them with the update feeds (section 12) |
| root | `npm run catalog` | Builds the site catalog, signs it with `PQ_ENV`'s key and publishes it, unless it is the one published (section 16) |
| root | `npm run legal` | Renders the terms of service and privacy policy and publishes them for `PQ_ENV` (section 13) |
| root | `npm run billing-pages` | Renders the pages Stripe's Checkout and portal come back to and publishes them for `PQ_ENV` (section 9) |

A synth needs no AWS credentials: `npm run synth` with no profile synthesizes dev as an
environment-agnostic template.

## 9. Stripe (Phase 8)

Each environment has its own Stripe account, or sandbox, and key: dev's is the owner's test-mode
sandbox. Nothing of Stripe's is in the repository or the app. The key lives in Secrets Manager
under `prequal-checker/<env>/stripe-secret-key` (the stack's `StripeSecretKeyName` output), which
only the billing functions and the webhook read, as they run; the webhook endpoint's signing
secret lives in the stack's `PaymentWebhookSecret`, which the webhook alone reads.

**Setting an environment up** (dev is set up), with the operator's own credentials, from `backend/`:

1. Put the account's secret key in Secrets Manager, without it passing through the shell's history.
   A restricted key (`rk_`) with write access to Customers, Checkout Sessions, Customer portal,
   Prices, Products, Subscriptions and Webhook Endpoints does as well as the secret key (`sk_`):

   ```sh
   umask 077; read -rs KEY; printf %s "$KEY" > ~/stripe-key.txt; unset KEY
   aws secretsmanager create-secret --profile prequal-main --region us-east-1 --name prequal-checker/<env>/stripe-secret-key \
     --tags Key=app,Value=prequal-checker Key=env,Value=<env> --secret-string file://$HOME/stripe-key.txt
   rm ~/stripe-key.txt
   ```

2. Deploy the environment (section 5), so its routes and outputs exist.
3. Run the setup, a dry run first. It makes the products and monthly prices (by lookup key), the
   customer portal's two settings, and the webhook endpoint for the environment's API, whose
   signing secret it puts in the stack's `PaymentWebhookSecret`. Run again, it changes only what
   differs; it is how a price change is made too (a new price takes the lookup key, the old is
   archived; email customers 30 days before, as the terms say).

   ```sh
   export AWS_PROFILE=prequal-main
   npm run stripe -- --env <env> setup --dry-run
   npm run stripe -- --env <env> setup            # prod: add --yes
   ```

4. Publish the pages Checkout and the portal come back to, from the checkout's root:
   `PQ_ENV=<env> npm run billing-pages` (`-- --dry-run` renders them into `release/billing/`).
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

**Checking it** end to end in a test mode, with a test card (4242 4242 4242 4242, any future date
and CVC) and Stripe's test clocks for renewals: subscribe from the app's account card, and
`GET /me` turns `ACTIVE` once the webhook told the backend; the webhook's log
(`/aws/lambda/prequal-checker-<env>-stripeWebhook`) has a line an event, and refuses a request
without Stripe's signature with `400 signature_invalid`. Stripe's Dashboard (**Developers >
Webhooks**) shows each delivery and its answer, and can send one again.

## 10. Email from your own domain (before launch)

The user pool's emails (sign-up codes, password resets) come from Cognito's own sender, which needs
no setup but sends at most 50 a day, from `no-reply@verificationemail.com`. Before launch, prod
sends them through Amazon SES from the business's own domain:

1. In the SES console (us-east-1): **Identities > Create identity > Domain**, the sending domain,
   with Easy DKIM; add the DNS records it shows, and a custom MAIL FROM domain. Wait for
   "Verified".
2. **Account dashboard > Request production access**, so SES sends to any address, not just
   verified ones.
3. In `infra/lib/environments.ts`, set prod's `email` to
   `{ sender: "ses", from: "no-reply@<domain>", fromName: "OneProfile", verifiedDomain: "<domain>", sesRegion: "us-east-1" }`,
   and deploy prod (section 5). The user pool is updated in place, not replaced: read the diff.

SES costs about $0.10 a 1,000 emails. Staging can do the same with its own address, or keep Cognito's.

**Each new device's code**, and each code that moves the account's session to another computer,
is emailed by the backend itself (the `devicesRegister` and `sessionsLease` functions), with
SES, from the environment's `deviceCodes` sender in `infra/lib/environments.ts`; the functions may
send as that identity alone, and from its address alone (in SES's sandbox, where every recipient is
an identity of the account that SES also authorizes the send against, to any of them, from that
address alone). There is no other way to send them, so an
environment without one isn't deployed: the synth stops and says why.

- **dev** sends from `quietharbor@maxxspace.com`, a [mail.tm](https://mail.tm) mailbox (readable
  through its API), verified in SES as an email address. The account's SES is in its **sandbox**,
  where mail goes only to verified addresses, so in dev **every account that adds a computer or
  takes its session over from another, the owner's and each tester's included, needs its email
  verified in SES first**, until the account
  has production access (below):

  - **A tester** the owner invites from the app's Testers card: the invite starts it. SES emails the
    tester a link ("Amazon Web Services - Email Address Verification Request", from
    `no-reply-aws@amazon.com`), and the app tells the owner the tester must open it. Inviting the
    same tester again sends the link again, until it is opened.
  - **The owner's account, or a test account**, by hand. SES emails the address its link, which
    must be opened (within 24 hours) before a code can reach it:

    ```sh
    aws sesv2 create-email-identity --email-identity <the account's email> --profile prequal-main --region us-east-1
    aws sesv2 get-email-identity --email-identity <the account's email> --profile prequal-main --region us-east-1 --query VerifiedForSendingStatus
    aws sesv2 delete-email-identity --email-identity <test account's email> --profile prequal-main --region us-east-1   # a test account's, once done
    ```

  Until then, adding a computer (or taking the session over) answers `503 code_not_sent` with
  `reason: address_unverified` (the
  function's log says SES's "Email address is not verified"), and the app's Account card says the
  code couldn't be sent, why, and offers Try again; a code never sent counts against no limit. The
  sandbox also allows 200 emails a day, one a second. The owner's dev address
  (`toniojbusiness@gmail.com`) was verified this way on 2026-10-14.
- **staging** sends from the same mailbox, as "OneProfile (staging)", in the same sandbox: its
  accounts' addresses are verified in SES as dev's are. Once the domain is verified, it can move to
  an address of it (step 4 below).
- **prod** names none yet, and so can't be deployed. Its sender is set up at launch, below.

### At launch: SES production access and prod's own sending domain

Both are left for launch, and both are the operator's to do: production access is a request to
AWS, and the domain's DNS records are the business's.

**Production access is account-wide**: once AWS grants it, SES in 976033325938's us-east-1 sends
to any address, for dev as much as prod (they share the account). Ask for it once the business's
domain and website are ready, as AWS reviews the request against them:

1. Request it (or in the SES console: **Account dashboard > Request production access**):

   ```sh
   aws sesv2 put-account-details --profile prequal-main --region us-east-1 \
     --production-access-enabled --mail-type TRANSACTIONAL --contact-language EN \
     --website-url https://<the business's website> \
     --additional-contact-email-addresses <the operator's email> \
     --use-case-description "OneProfile, a desktop app, emails a 6-digit code to the verified email of a customer's own account each time they add a computer to it: at most 10 a day an account, plain text, never marketing. Recipients are the account holders themselves, who signed up in the app and confirmed their address. Bounces and complaints are watched in SES's account dashboard and its reputation metrics."
   ```

2. AWS answers by email, usually within a day; it may ask for more. Then:
   `aws sesv2 get-account --profile prequal-main --region us-east-1 --query ProductionAccessEnabled`
   is `true`, and `--query SendQuota` shows the new daily quota.

**Prod's sending domain**, so its codes and the user pool's emails come from the business, out of
the sandbox (the synth refuses prod anything else):

1. Verify the domain with Easy DKIM, and add the three DNS records it names:

   ```sh
   aws sesv2 create-email-identity --profile prequal-main --region us-east-1 --email-identity <domain> --dkim-signing-attributes NextSigningKeyLength=RSA_2048_BIT
   aws sesv2 get-email-identity --profile prequal-main --region us-east-1 --email-identity <domain> --query DkimAttributes.Tokens
   # for each token: CNAME  <token>._domainkey.<domain>  ->  <token>.dkim.amazonses.com
   ```

2. A MAIL FROM domain of its own, so SPF aligns, and a DMARC policy:

   ```sh
   aws sesv2 put-email-identity-mail-from-attributes --profile prequal-main --region us-east-1 --email-identity <domain> --mail-from-domain mail.<domain> --behavior-on-mx-failure USE_DEFAULT_VALUE
   # MX   mail.<domain>   10 feedback-smtp.us-east-1.amazonses.com
   # TXT  mail.<domain>   "v=spf1 include:amazonses.com ~all"
   # TXT  _dmarc.<domain> "v=DMARC1; p=quarantine; rua=mailto:<an address of the domain>"
   ```

3. Wait until it is verified: `aws sesv2 get-email-identity --profile prequal-main --region us-east-1 --email-identity <domain> --query '[VerifiedForSendingStatus, MailFromAttributes.MailFromDomainStatus]'`
   says `[true, "SUCCESS"]`.
4. In `infra/lib/environments.ts`, set prod's
   `deviceCodes` to `{ from: "no-reply@<domain>", fromName: "OneProfile", identity: "<domain>" }`
   (no `sandbox`) and its `email` to
   `{ sender: "ses", from: "no-reply@<domain>", fromName: "OneProfile", verifiedDomain: "<domain>", sesRegion: "us-east-1" }`,
   and staging's the same with its own address or the same domain. Deploy each (section 5), reading
   the diff: the user pool is updated in place, not replaced.
5. With production access granted, set dev's `deviceCodes.sandbox` to `false` and deploy dev: its
   code sender is then granted the sender's identity alone, and the tester invite no longer starts
   verifications. Delete the dev identities verified only for the sandbox
   (`aws sesv2 list-email-identities`), keeping `quietharbor@maxxspace.com` and the domain.
   Staging's `sandbox` goes the same way, or staging moves to an address of the domain.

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
- **Tearing down**: `npm run destroy:dev` empties dev's downloads and catalog buckets and deletes dev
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
2. Merge it to master, then **Actions > Release the app > Run workflow**: branch `master`, the
   environment, and its name typed again (`.github/workflows/release.yml`). On a Mac runner, with
   the environment's deployer role (section 15), it runs `npm run release` as below. Ask the
   captain before each staging and prod run. Or from a Mac, with the deployer's credentials
   (section 3), from the checkout's root:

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
   `--skip-build` too. It builds the Windows installer (NSIS, x64) and the Mac disk image and zip
   (universal: Apple Silicon and Intel), checks each feed names the version and each file's
   SHA-512, then uploads to
   `s3://<DownloadsBucketName>/releases/`: the version's files first, then the latest-named copies,
   then the feeds, so an app never reads a feed naming a file not there yet. It ends by checking
   the files answer through CloudFront and printing the download links. `--platform win` or
   `--platform mac` publishes one (a PC can build only Windows'); `--version 1.2.3` builds that
   version instead of `package.json`'s (for CI, from the tag).
3. The links to give customers, which always hold the newest release:
   `<DownloadsUrl>/releases/OneProfile-latest-win-x64.exe` and
   `<DownloadsUrl>/releases/OneProfile-latest-mac-universal.dmg`. CloudFront serves the new
   ones within a minute.

Installed apps check on start (after 10 seconds) and every 4 hours. On Windows the update
downloads in the background and the sidebar shows **Restart to update** (it waits for a run going
on to end; quitting installs it too). On a Mac, the sidebar shows **A new version is available**
with **Download**: the customer opens the disk image and drags OneProfile to Applications,
replacing the old one, as unsigned Mac apps can't replace themselves. Updates use no AWS
credentials: the feed and installers are public files behind CloudFront.

Turn updates off for a run with `PQ_UPDATES=0` or `--no-updates`. Command-line, `--isolated` and
spool runs, `--test-mode` and `npm start` never check; `PQ_UPDATES=1 npm start` checks from the
checkout (it reports the version in `package.json`). Each check is logged in `logs/updates.log`
in userData.

**What a customer sees with an unsigned build** (the builds aren't code-signed, the captain's
decision), to put beside the download links:

- **Windows**: the browser may say the file "isn't commonly downloaded": choose **Keep**. Running
  it, SmartScreen shows "Windows protected your PC": click **More info**, then **Run anyway**.
  The installer puts OneProfile in the user's programs and the Start menu, with no administrator
  rights; updates install without asking again.
- **macOS**: opening OneProfile the first time says Apple could not verify it is free of
  malware: click **Done** (not Move to Trash), open **System Settings > Privacy & Security**,
  scroll to "OneProfile was blocked to protect your Mac", click **Open Anyway** and confirm with
  the Mac's password. It opens normally from then on, and again after each new version is
  dragged in (the same steps once more).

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
   "Phase 3, concretely"). The pages go first, so no one is asked to accept a version they can't
   read yet.
4. At their next sign-in, customers see the newer version in `GET /me` and are asked to accept it;
   until they do, every route that does something answers `403 terms_required`. Each acceptance is
   recorded with its version and time.

The terms promise notice before a new version takes effect (section 16 of the terms), and 30 days
before a new price: email customers before step 3.

A correction that changes no one's rights (a typo) can be published under the same version, and
is out within 5 minutes.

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
npm run admin -- --env prod plan starter                          # what Starter allows
npm run admin -- --env prod plan starter --max-devices 2 --yes    # for every Starter account, at once
npm run admin -- --env dev owner owner@example.com --invite       # the owner's account, made if there is none
npm run admin -- --env dev audit                                  # who changed whose role, newest first
```

| Command | What it does |
| --- | --- |
| `show <user>` | The account's state, access decision, plan and entitlements, and its items: its devices, the codes waiting (never their hashes) and its profile claims among them |
| `disable <user> --reason "<why>"` | Every route refuses the account (`403 account_disabled`) and `GET /me` says `DISABLED`, until it is enabled |
| `enable <user>` | Turns it back on |
| `grant <user> [--max-devices N] [--max-profiles N] [--swaps-per-30-days N] [--trial-hours N] --reason "<why>"` | Overrides those of the plan's limits for this account (its `ENTITLEMENTS` item) |
| `grant <user> --clear` | Removes the account's overrides |
| `plan <starter\|pro> [the same limits]` | Shows what a plan allows, or changes it for every account on it (its `PLAN#` item) |
| `subscription <user> --status <ACTIVE\|PAST_DUE\|CANCELLED\|EXPIRED> --plan <starter\|pro> [--period-end <time>] [--past-due-since <time>] [--cancel-at-period-end]` | For tests, in dev and staging only: sets the account's subscription (`provider: admin`). A past due one is past due from now unless told; a cancelled one needs `--period-end` |
| `subscription <user> --delete` | For tests: removes it |
| `owner <user> [--invite]` | Makes the account the owner's (the user pool's `owners` group): unrestricted, never billed, and the one that may invite testers in the app (aws-architecture.md, "The owner and testers, as built"). With `--invite`, an email that has no account gets one, its email verified, and Cognito emails it a temporary password; without it, a mistyped address is refused rather than made an owner. Its sign-ins have the role at their next token, within the hour |
| `owner <user> --remove` | Takes the owner's role back, within the hour |
| `audit [--limit N]` | The latest records (20 by default) of role changes: each tester invited, granted or cancelled from the app, and each `owner` change, with who made it and when |

`show` also says the account's role (`owner`, `tester` or none), its groups and its tester grant.
The owner's role is given only here, never by the app or a route; the owner's own account is made
in each environment with `owner --invite` (prod's at launch), and its testers from the Testers
panel of the app's Admin view.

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
| **Release the app** (`release.yml`) | Only by hand, from master, with the environment's name typed to confirm | The app's installers and update feeds, to that environment's downloads (section 12) |

Each calls `deploy.yml`, which, in the GitHub environment of the same name:

1. Refuses a run from any branch but master, or whose confirmation isn't the environment's name.
2. Runs the backend's and the infrastructure's tests.
3. Takes the environment's deployer role, `prequal-checker-<env>-deployer` (`DeployerRoleArn`),
   and makes the stack's change set with `cdk deploy --no-execute`.
4. Reads it (`infra/scripts/changeSet.ts check`, its table in the run's summary), and **refuses
   one that replaces or removes the environment's data**: the table, the user pool and its app
   client, the secrets, the downloads and catalog buckets, or the catalog key
   (`DATA_RESOURCES` in `infra/lib/backendStack.ts`). Such a change is deployed from a laptop,
   its diff read first and the captain asked (section 5).
5. Runs it and waits for the stack (`changeSet.ts execute`), then checks the environment's entry in
   `config/backend.json` against the stack's outputs: a changed one is a warning, with the diff to
   commit in the run's summary.
6. Publishes the terms and privacy pages (section 13) and the billing pages (section 9).
7. Takes the catalog publisher role, `prequal-checker-<env>-catalog-publisher`, and publishes the
   site catalog (section 16), unless it is the one published.

Run staging and prod from the **Actions** tab: the workflow, **Run workflow**, branch `master`,
type the environment's name, **Run workflow**. Ask the captain before each.

**The roles** (`infra/lib/github.ts`) are the stack's own, made by its deploy: each trusts GitHub's
OIDC provider for this repository's jobs in its own GitHub environment alone (the subject
`repo:toniojbusiness@266634719/prequal-checker@1418142176:environment:<env>`: this repository's
subjects are immutable, naming the owner and the repository by their numeric ids too, so a renamed
or recreated repository of the same name isn't trusted). The deployer may change its own stack and
nothing else: it may not assume the CDK bootstrap's deploy role, which could deploy any stack of
the account, so the CDK CLI says "could not be used to assume ... Proceeding anyway" and goes on
with the deployer's own credentials: it makes and runs its stack's change sets, hands
CloudFormation the bootstrap's execution role, uploads to the bootstrap's bucket, reads the catalog
key's public key, uploads to the downloads bucket's `legal/` and `billing/`, and reads and
writes its `releases/` (the release workflow), and nothing else of it. It can't sign a catalog;
the publisher can do nothing else.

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
`infra/lib/environments.ts`) and the environment's publisher role may sign: the key's policy names
them, and no function may use the key. Signed-in apps take a new catalog at their next check: at
the start, at a sign-in, and every 30 minutes.

**From GitHub Actions**, as each deploy's last step (section 15): dev's on every push to master,
staging's and prod's when their workflow is run. GitHub's OpenID Connect token is traded for the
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

`<domain>` is the business's sending domain (one the captain owns, with its DNS at hand), and
`<owner email>` the captain's own address for the app.

### Before either release

1. **GitHub environments take deploys from master alone**, once the plan enforces it. On GitHub's
   free plan this private repository's branch policies are not enforced: staging's, turned on with
   no branch in it, still let the Deploy staging workflow run from master on 2026-10-15, and the
   workflows' own check (from master, the name typed) is what refuses another branch. With GitHub
   Pro, the policies below hold; `dev` takes any branch until this:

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
   secret key in `prequal-checker/staging/stripe-secret-key`, then its products, prices, portal and
   webhook (section 9):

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
   `staging`, type `staging` (section 12). It publishes `package.json`'s version.
8. **The owner's account and test accounts**: staging's codes come from dev's mailbox in SES's
   sandbox, so verify each address in SES first (section 10), then
   `cd backend && npm run admin -- --env staging owner <owner email> --invite`.
9. **Try it**: the Windows checklist ([windows.md](windows.md), "Testing a release on a Windows
   PC") against staging, and on the Mac.

### Before prod

10. **Verify the sending domain in SES**, with Easy DKIM, a MAIL FROM domain of its own and DMARC:
    section 10, "At launch", **Prod's sending domain**, steps 1 to 3 (each command and DNS record
    there), until `get-email-identity` says `[true, "SUCCESS"]`.
11. **Move SES out of its sandbox**: section 10, "At launch", **Production access**, with
    `put-account-details` (the account's, in us-east-1: dev and staging leave it too). With no
    website, `--website-url` can be staging's terms page, `<staging DownloadsUrl>/legal/terms-of-service.html`.
    Wait for AWS's answer (about a day, by email) and `get-account`'s `true`.
12. **Point prod at the domain**: section 10's step 4, in `infra/lib/environments.ts` (a pull
    request): prod's `deviceCodes` and `email` to the domain's `no-reply@<domain>`. Then
    `npm --prefix infra test`, and the synth no longer refuses prod.

### Releasing prod

13. **Its first deploy, from a laptop**, the diff read (every resource new), then commit
    `config/backend.json`:

    ```sh
    cd infra && npm run diff -- -c env=prod && npm run deploy:prod && cd ..
    ```

14. **Stripe, test mode first**: prod's own Stripe account, its test key in
    `prequal-checker/prod/stripe-secret-key` (`create-secret`, as in step 5), and
    `cd backend && npm run stripe -- --env prod setup --dry-run && npm run stripe -- --env prod setup --yes`.
15. **The pages and the catalog**: **Actions > Deploy prod > Run workflow**, branch `master`, type
    `prod`. From then on every prod release is this one step.
16. **The app**: **Actions > Release the app > Run workflow**, branch `master`, environment
    `prod`, type `prod` (section 12).
    The links to give customers are `<DownloadsUrl>/releases/OneProfile-latest-win-x64.exe` and
    `-mac-universal.dmg`, with section 12's words for the unknown-developer warnings.
17. **The prod owner's account**: `cd backend && npm run admin -- --env prod owner <owner email> --invite --yes`.
    Cognito emails a temporary password; the first sign-in sets your own.
18. **Check it end to end in test mode** (section 9, "Checking it"), with a test account: a
    checkout with 4242 4242 4242 4242 turns `GET /me` `ACTIVE`. Delete the account after
    (`aws cognito-idp admin-delete-user`, and its Stripe test customer).
19. **Go live with Stripe**: in prod's Stripe account, activate payments (business details, bank
    account), then put its live secret key in prod's secret and make live mode's products, prices,
    portal and webhook, whose signing secret the script puts in the stack's `PaymentWebhookSecret`:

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
temporary password, and it is in `owners`, waiting on its first sign-in. Device codes in dev reach
only addresses verified in SES's sandbox (section 10), so its address, and a dev tester's, is
verified there before a computer is added (a tester's, by the owner's invite).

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
  doesn't exist), and the setup waits for the plans' change. The deploy needs no key: only the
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

Each alarm topic's email subscription, dev's and staging's, still waits on its confirmation
(step 2).

Prod is not deployed yet: section 17 releases it. The bootstrap is done for 976033325938 in us-east-1. (A
first trial of dev in another of the captain's accounts was deleted with its bootstrap stack; nothing
of the backend is left there.)

## A new laptop, in short

1. Install Node.js, Git and the AWS CLI (section 1).
2. Clone the repository and `npm ci` its three folders (section 2).
3. `aws configure sso --profile prequal-main` and `aws sso login --profile prequal-main` (section 3).
4. Deploy (section 5). The bootstrap is already done for the account and region.
