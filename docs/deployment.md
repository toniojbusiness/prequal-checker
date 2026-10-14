# Deploying the backend

How to set up a computer to deploy the backend, deploy each environment, check it, roll it back,
and move deploys to GitHub Actions so no one's laptop is needed. What is deployed, and why, is in
[aws-architecture.md](aws-architecture.md).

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
   (section 11).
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

(Dev is deployed: see "Deployed so far" at the end.)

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
export PQ_ALARM_EMAIL=you@example.com   # optional: where the 5xx alarm is emailed; confirm the email AWS sends
npm run diff -- -c env=prod              # read it first, see below
npm run deploy:prod
```

(`-c account=... -c region=... -c alarmEmail=...` on a `npx cdk` command line do the same as the
variables.)

**Read the diff before every staging and prod deploy.** Look for `[-]` (deleted) and
`replace` on the user pool (`UserPool`), its app client, the table (`Table`) or the secret.
A replaced user pool is a new, empty one, and passwords can't be moved: stop and ask before
deploying any change that replaces it (aws-architecture.md, "Changes that would destroy data").

A first deploy takes a few minutes. Its outputs:

| Output | What it is |
| --- | --- |
| `ApiUrl` | The API's base URL |
| `UserPoolId`, `UserPoolClientId`, `Region` | What the app signs in with (Phase 3): public, not secrets |
| `TableName` | The DynamoDB table |
| `PaymentWebhookSecretArn` | The secret Stripe's webhook signing secret goes in (Phase 8) |
| `Environment` | dev, staging or prod |

## 6. Check it

```sh
curl https://<ApiUrl>/health
# {"status":"ok","environment":"dev","version":"0.1.0"}
curl -i https://<ApiUrl>/me
# HTTP/2 401 ... {"message":"Unauthorized"}: the authorizer turns away a request without a token
```

The functions' logs are in CloudWatch, `/aws/lambda/prequal-checker-<env>-health` and `-me`;
the API's access logs in `/aws/apigateway/prequal-checker-<env>`. A Logs Insights query for the
last day's server errors:

```
fields @timestamp, route, status, integrationError
| filter status like /^5/
| sort @timestamp desc
```

## 7. Point the app at a backend

The app talks to the environment it was built for: `PQ_ENV` when `build.mjs` runs, dev by default,
and that environment's entry in `config/backend.json`. Only that entry goes into the app.

```sh
npm start                          # the app, built for dev
PQ_ENV=staging npm start           # built for staging
PQ_ENV=prod npm run dist:win       # a release, for customers: prod's entry alone
```

(In Windows PowerShell: `$env:PQ_ENV = "prod"; npm run dist:win`.)

An environment whose entry is `null` (not deployed yet) leaves the app without a backend, which
it doesn't need yet: it works as it always has.

`config/backend.json` is written, never edited by hand: `npm run deploy:<env>` writes the
environment's entry after each deploy.

It is committed. The app's build reads it, so a fresh clone, a new laptop or a CI release must
build the same app from the same commit without asking AWS anything. Nothing in it is secret: the
API URL, user pool id and app client id are public identifiers that every copy of the app carries
(the app client has no secret), and what does need protecting (AWS credentials, the webhook
secret) is never in it. To write it again from the last deploy's outputs, run
`npm run app-config -- <env>` in `infra/`; on a laptop with no `cdk-outputs/`, `npm run deploy:<env>`
with no changes writes them again. The entry only changes when an environment's stack is made
anew.

## 8. Scripts

| Where | Script | What it does |
| --- | --- | --- |
| `backend/` | `npm run build` | Bundles each handler in `src/handlers` to `dist/<name>/index.mjs` |
| `backend/` | `npm run typecheck` | Type-checks the handlers and tests |
| `backend/` | `npm test` | The handlers' unit tests |
| `infra/` | `npm run build` | Type-checks the CDK app and tests |
| `infra/` | `npm test` | Synthesizes dev, staging and prod and checks their templates |
| `infra/` | `npm run synth -- -c env=<env>` | Writes an environment's CloudFormation template to `cdk.out/` (staging and prod need the account and region, which may be placeholders for a synth) |
| `infra/` | `npm run diff -- -c env=<env>` | What a deploy would change |
| `infra/` | `npm run deploy:dev`, `deploy:staging`, `deploy:prod` | Deploys that environment |
| `infra/` | `npm run destroy:dev` | Deletes the dev stack and its data |
| `infra/` | `npm run app-config -- <env>` | Writes the environment's entry in `config/backend.json` from `cdk-outputs/<env>.json` |
| root | `npm test` | The app's tests, the API layer's included |

A synth needs no AWS credentials: `npm run synth` with no profile synthesizes dev as an
environment-agnostic template.

## 9. The webhook secret (Phase 8)

Once Stripe is set up, put its webhook signing secret (`whsec_...`) in the stack's secret, without
it passing through the shell's history:

```sh
umask 077; read -rs SECRET; printf %s "$SECRET" > ~/whsec.txt; unset SECRET
aws secretsmanager put-secret-value --profile prequal-main --secret-id <PaymentWebhookSecretArn> --secret-string file://$HOME/whsec.txt
rm ~/whsec.txt
```

## 10. Rolling back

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
- **Tearing down**: `npm run destroy:dev` deletes dev and its data. Staging and prod refuse
  (termination protection), and even with it turned off their table, user pool and secret stay.
  A stack re-created after that finds the table's name taken: `cdk import` the retained table
  rather than deleting it.

## 11. Deploying from GitHub Actions (recommended next)

So that production never needs a laptop, deploys can run in GitHub Actions with OpenID Connect:
GitHub proves the workflow's identity to AWS, which hands it short-lived credentials. No AWS key
is ever stored in GitHub.

Once, in the AWS account (a small CDK stack can own these later):

1. **IAM > Identity providers > Add provider**: OpenID Connect, provider URL
   `https://token.actions.githubusercontent.com`, audience `sts.amazonaws.com`.
2. A role per environment, such as `prequal-checker-deploy-prod`, trusted by that provider with
   the conditions `token.actions.githubusercontent.com:aud` = `sts.amazonaws.com` and
   `token.actions.githubusercontent.com:sub` = `repo:toniojbusiness/prequal-checker:environment:prod`.
   Its only permission: `sts:AssumeRole` on the CDK bootstrap roles
   (`arn:aws:iam::976033325938:role/cdk-hnb659fds-*`), through which CDK deploys.

In GitHub, **Settings > Environments**: `dev`, `staging` and `prod` (prod with a required
reviewer), each with the variables `AWS_ACCOUNT_ID`, `AWS_REGION` and `AWS_DEPLOY_ROLE_ARN`.

A workflow along these lines (`.github/workflows/deploy.yml`):

```yaml
name: Deploy backend
on:
  workflow_dispatch:
    inputs:
      environment: { type: choice, options: [dev, staging, prod], required: true }
permissions:
  id-token: write   # for the OIDC token
  contents: read
jobs:
  deploy:
    runs-on: ubuntu-latest
    environment: ${{ inputs.environment }}
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: { node-version: 24 }
      - run: npm ci --prefix backend && npm ci --prefix infra
      - run: npm --prefix backend test && npm --prefix infra test
      - uses: aws-actions/configure-aws-credentials@v4
        with:
          role-to-assume: ${{ vars.AWS_DEPLOY_ROLE_ARN }}
          aws-region: ${{ vars.AWS_REGION }}
      - run: npx cdk deploy -c env=${{ inputs.environment }} --require-approval never --outputs-file cdk-outputs/${{ inputs.environment }}.json
        working-directory: infra
        env:
          CDK_DEPLOY_ACCOUNT: ${{ vars.AWS_ACCOUNT_ID }}
          CDK_DEPLOY_REGION: ${{ vars.AWS_REGION }}
```

A second workflow can run the tests on every pull request, and deploy dev on every push to the
default branch.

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

**Dev's next deploy must start afresh.** Since that deploy, the stack is split into a construct
a feature area (aws-architecture.md, "How `infra/` is laid out"), which moves every resource to a
new logical id. CloudFormation would create each anew before deleting the old, and the named
ones (the table, functions, log groups) would collide. Dev holds no customer data, so:

```sh
cd infra
export AWS_PROFILE=prequal-main
npm run destroy:dev     # answer y
npm run deploy:dev      # writes config/backend.json's new dev entry: commit it
```

Staging and prod, deployed after the split, never need this: the table's, user pool's, app
client's and secret's logical ids are now fixed, whichever construct they sit in.

Staging and prod are not deployed yet. The bootstrap is done for 976033325938 in us-east-1. (A
first trial of dev in another of the captain's accounts was deleted with its bootstrap stack; nothing
of the backend is left there.)

## A new laptop, in short

1. Install Node.js, Git and the AWS CLI (section 1).
2. Clone the repository and `npm ci` its three folders (section 2).
3. `aws configure sso --profile prequal-main` and `aws sso login --profile prequal-main` (section 3).
4. Deploy (section 5). The bootstrap is already done for the account and region.
