# API contract

Every route of the backend's API, built and planned: what it takes, what it answers, who may call
it, and how it fails. The app's side of it is `src/main/api/contract.ts` (the shapes) and one
service a feature in `src/main/api/`; the backend's is one construct a feature in `infra/lib/` and
a handler a route in `backend/src/handlers/`. Why each exists is in
[aws-architecture.md](aws-architecture.md).

| Route | Auth | Phase | Construct | App service |
| --- | --- | --- | --- | --- |
| `GET /health` | open | 1, built | `api.ts` | `statusService.ts` |
| `GET /me` | token | 1, built (`userId`; `terms` in 3; `account` and `entitlements` in 4; `device` and `profiles` in 5; `account.role` and `account.tester` with the owner and testers; `session` in 9; `account.usage` with OneProfile Run; `account.business` with OneProfile Business; `account.referral` and `account.promotion` with promo codes and referrals) | `account.ts` | `subscriptionService.ts`, `authService.ts`, `profileService.ts`, `rewardsService.ts` |
| `POST /terms` | token | 3, built | `account.ts` | `authService.ts` |
| `POST /devices/register` | token, installation | 5, built | `devices.ts` | `deviceService.ts` |
| `GET /devices` | token | 5, built | `devices.ts` | `deviceService.ts` |
| `DELETE /devices/{installationId}` | token | 5, built | `devices.ts` | `deviceService.ts` |
| `POST /sessions/lease` | token, active device | 5, built (step 9) | `devices.ts` | `sessionService.ts` |
| `DELETE /sessions/lease` | token, installation | 5, built (step 9) | `devices.ts` | `sessionService.ts` |
| `GET /sites` | token, active device, session | 6, built with 5 | `sites.ts` | `sitesService.ts` |
| `POST /profiles/claim` | token, active device, session | 6, built with 5; enforced at runs, with swaps and corrections; asked at each save too (drafts) | `sites.ts` | `profileService.ts` |
| `POST /profiles/release` | token, active device, session | built with profile limits (docs/profile-limits.md), in the claim's function | `sites.ts` | `profileService.ts` |
| `POST /admin/testers` | token, active device, session, owner | built | `admin.ts` | `testerService.ts` |
| `GET /admin/testers` | token, active device, session, owner | built | `admin.ts` | `testerService.ts` |
| `DELETE /admin/testers/{userId}` | token, active device, session, owner | built | `admin.ts` | `testerService.ts` |
| `POST /admin/accounts/{userId}/limits` | token, active device, session, owner | built with profile limits, in the testers' DELETE's function | `admin.ts` | `limitsService.ts` |
| `POST /admin/business` | token, active device, session, owner | built with OneProfile Business | `business.ts` | `businessService.ts` |
| `GET /admin/business` | token, active device, session, owner | built with OneProfile Business | `business.ts` | `businessService.ts` |
| `POST /admin/business/{userId}/price` | token, active device, session, owner | built with OneProfile Business | `business.ts` | `businessService.ts` |
| `POST /admin/business/{userId}/end` | token, active device, session, owner | built with OneProfile Business | `business.ts` | `businessService.ts` |
| `GET /admin/overview` | token, active device, session, owner | built with the Admin dashboard | `dashboard.ts` | `adminService.ts` |
| `GET /admin/runs` | token, active device, session, owner | built with the Admin dashboard; `?view=sites` with site outcomes | `dashboard.ts` | `adminService.ts` |
| `GET /admin/customers` | token, active device, session, owner | built with the Admin dashboard | `dashboard.ts` | `adminService.ts` |
| `POST /site-requests` | token, active device, session | built with site requests | `siteRequests.ts` | `adminService.ts` |
| `GET /admin/site-requests` | token, active device, session, owner | built with site requests | `siteRequests.ts` | `adminService.ts` |
| `POST /admin/site-requests/{domain}` | token, active device, session, owner | built with site requests | `siteRequests.ts` | `adminService.ts` |
| `POST /reports` | token | built with problem reports | `reports.ts` | `reportService.ts` |
| `POST /reports/signed-out` | open, installation in the body | built with problem reports | `reports.ts` | `reportService.ts` |
| `GET /admin/reports` | token, active device, session, owner | built with problem reports | `reports.ts` | `adminService.ts` |
| `GET /admin/reports/{reportId}` | token, active device, session, owner | built with problem reports | `reports.ts` | `adminService.ts` |
| `POST /site-outcomes` | token | built with site outcomes, in the problem reports' function | `reports.ts` | `siteOutcomeService.ts` |
| `POST /billing/checkout` | token, the terms, not disabled, not never billed | 8, built | `payments.ts` | `upgradeService.ts` |
| `POST /billing/portal` | token | 8, built | `payments.ts` | `upgradeService.ts` |
| `GET /billing/switch` | token, the terms, not disabled, not never billed | built with paying the difference to yearly | `payments.ts` | `upgradeService.ts` |
| `POST /runs` | token, active device, session | built with OneProfile Run; charged as each run starts | `payments.ts` | `runService.ts` |
| `POST /runs/{runId}/begin` | token, active device, session | built with Run charged as each run starts | `payments.ts` | `runService.ts` |
| `POST /runs/{runId}/refund` | token, active device | built with Run charged as each run starts | `payments.ts` | `runService.ts` |
| `POST /webhooks/stripe` | open, Stripe's signature | 8, built | `payments.ts` | none: Stripe calls it |
| `POST /referrals/claim` | token, the terms, not disabled, not never billed, machine key | built with promo codes and referrals | `rewards.ts` | `rewardsService.ts` |
| `POST /promotions/redeem` | token, active device, session, the account checks | built with promo codes and referrals | `rewards.ts` | `rewardsService.ts` |
| `POST /admin/promotions` | token, active device, session, owner | built with promo codes and referrals | `rewards.ts` | `promotionService.ts` |
| `GET /admin/promotions` | token, active device, session, owner | built with promo codes and referrals | `rewards.ts` | `promotionService.ts` |
| `POST /admin/promotions/{promotionId}/end` | token, active device, session, owner | built with promo codes and referrals | `rewards.ts` | `promotionService.ts` |
| `GET /account/data` | token | built with your data | `dataRights.ts` | `accountDataService.ts` |
| `DELETE /account` | token, the password proved in the last 5 minutes, not the owner | built with your data | `dataRights.ts` | `accountDataService.ts` |
| `POST /account/email` | token; a new address, the password proved in the last 5 minutes | built with Change email, in `GET /me`'s function | `account.ts` | `authService.ts` |
| `GET /backup` | token, active device, the account checks | built with backups | `backups.ts` | `backupService.ts` |
| `GET /backup/versions` | token, active device, the account checks | built with backups | `backups.ts` | `backupService.ts` |
| `GET /backup/versions/{versionId}` | token, active device, the account checks | built with backups | `backups.ts` | `backupService.ts` |
| `POST /backup/upload` | token, active device, the account checks | built with backups | `backups.ts` | `backupService.ts` |
| `DELETE /backup` | token | built with backups | `backups.ts` | `backupService.ts` |
| `POST /phone/pairing` | token, active device, the account checks | built with the phone companion | `phones.ts` | `phoneService.ts` |
| `GET /phone/pairing` | token, active device, the account checks | built with the phone companion | `phones.ts` | `phoneService.ts` |
| `DELETE /phone/pairing` | token, active device, the account checks | built with the phone companion | `phones.ts` | `phoneService.ts` |
| `POST /phone/pairs` | token, active device, the account checks | built with the phone companion | `phones.ts` | `phoneService.ts` |
| `GET /phone/pairs` | token, active device, the account checks | built with the phone companion | `phones.ts` | `phoneService.ts` |
| `DELETE /phone/pairs/{pairId}` | token, active device, the account checks | built with the phone companion | `phones.ts` | `phoneService.ts` |
| `POST /phone/relay/ticket` | token, active device, the account checks | built with the phone companion | `phones.ts` | `phoneService.ts` |
| `POST /phone/relay/send` | token, active device, the account checks | built with the phone companion | `phones.ts` | `phoneService.ts` |
| `GET /phone/app/pairing` | the phone app's token, the account checks | built with the phone companion | `phones.ts` | the phone app (`src/phone/link.ts`) |
| `POST /phone/app/pairing` | the phone app's token, the account checks | built with the phone companion | `phones.ts` | the phone app |
| `DELETE /phone/app/pair` | the phone app's token, the account checks, its pair | built with the phone companion | `phones.ts` | the phone app |
| `POST /phone/app/ticket` | the phone app's token, the account checks, its pair | built with the phone companion | `phones.ts` | the phone app |
| `POST /phone/app/send` | the phone app's token, the account checks, its pair | built with the phone companion | `phones.ts` | the phone app |
| The relay (WebSocket): `$connect`, `$disconnect`, `ping` | a ticket (`$connect`) | built with the phone companion | `phones.ts` | `src/shared/relayClient.ts` |

## Conventions

- **Base URL**: the environment's `apiUrl` in `config/backend.json`. HTTPS only.
- **Bodies** are JSON (`content-type: application/json`), UTF-8. Times are ISO 8601 in UTC
  (`2026-10-14T01:30:00Z`).
- **Auth**:
  - *token*: `Authorization: Bearer <Cognito access token>`. API Gateway's authorizer checks its
    signature, issuer, expiry and app client before any function runs, and answers `401
    {"message":"Unauthorized"}` without a valid one. An ID token is refused with `401
    access_token_required`.
  - *installation*: also `X-Installation-Id: <the installation's UUID>` (`userData/installation.json`).
    The app sends it with every signed-in request, and with it `X-Machine-Key: <the computer's
    machine key>`: an HMAC-SHA256 (base64url, 43 characters) of the operating system's machine id
    (IOPlatformUUID on macOS, MachineGuid on Windows), made on the computer, never the id itself
    (`src/main/api/machineKey.ts`). GET /me uses it to give a computer one trial; the backend
    keeps only its own HMAC of it (aws-architecture.md, "Phase 4, as built"). A header of any
    other shape is ignored, as if not sent.
  - *active device*: the installation is a registered (`ACTIVE`) device of the account, and the
    request's sign-in is the one that registered it: the access token's `device_key`, the Cognito
    device the app signed in as (every device is remembered, so every sign-in has one). The same
    installation id from another sign-in (another computer it was copied to, or this one signed in
    anew as a new Cognito device) is `device_unregistered` until that sign-in registers it, which
    then replaces the first. So one of the plan's devices is one computer. Every route but
    `/health`, `/me`, `/terms`, the device routes themselves, the billing routes (which check the
    account themselves, `billingRefusal`), `DELETE /sessions/lease`, `DELETE /backup` and the webhook needs one (`checkedAccount`).
  - *session*: the installation holds the account's session lease (`POST /sessions/lease`). Every
    route that needs an active device needs it too, but the lease's own: refused `403
    session_required` (the app takes the session and asks again) or, where another computer took
    it over from this one, `409 session_taken_over`. The backup routes don't need it, so a computer
    that doesn't hold the session still backs up what it changed. The lease is the installation's, so the app, a
    spool runner and command-line runs on the computer share it. On OneProfile Business, while it
    has access, each active device holds a session of its own, all at once: none is ever refused
    for the session (`severalSessions`, `backend/src/lib/session.ts`).
  - *owner*: the access token's `cognito:groups` claim names `owners`, the user pool's group of the
    owner's account (aws-architecture.md, "The owner and testers"). Cognito signs it into the token
    and the authorizer checks the token, so the app can't claim it; only the administrator's script,
    with the operator's own AWS credentials, puts an account in the group, and no function may. A
    change to the group reaches a sign-in at its next token, within the hour. Any other account is
    refused `403 owner_required`, after the account, device and session checks.
- **Account checks**, on every route that does something (all but `/health`, `/me`, `/terms`, the
  billing routes, which have their own, the problem reports, which any account or none may send,
  `DELETE /backup`, which any signed-in account may use for its own data, and the webhook; `checkedAccount` in
  `backend/src/lib/accountCheck.ts` makes a route one): `403
  terms_required` until the current terms are accepted, `403 account_disabled`,
  `403 account_expired` with the `reason` (`GET /me`'s `account.access.reason`: a trial's sign-ups
  used, a paid period or tester grant over, unpaid past the grace, no trial to be had), `403 review_required` (unusual use: the
  device is to be checked again, how to be decided with the checks). Built (`accountRefusal`) but for
  `review_required`, which comes with Phase 6's unusual-use checks; they are the same decision as
  `GET /me`'s `account.access`, made at the server's time. Before them all comes the token's: an
  access token issued (`iat`) before the account's last password reset (`signedOutAt`, set by the
  user pool's post confirmation trigger) is refused `401 signed_out` on every route that reads the
  account (the checked ones, `GET /me` and the billing routes), as the reset signed out every
  computer. Then the device's: a
  sign-in whose device was removed is refused `403 device_removed` on every route, the device
  routes too. Then, on the routes that need an active device, `403 device_unregistered`; and last, on the routes that need the session, `403 session_required` or
  `409 session_taken_over`.
- **Update required**: the app sends `X-App-Version: <its version>` (package.json's) with every
  request. Where the environment has a minimum app version (an SSM parameter,
  `/prequal-checker/<env>/min-app-version`, set by `npm run admin -- --env <env> min-version <x.y.z>`,
  docs/deployment.md section 14; none until one is set), every route but `GET /health`, the
  webhook and the problem reports refuses an older app, or one that sends no version, with `426 update_required` and the
  `minimumVersion`, before any other check: the owner's and testers' too (the problem reports
  aren't, as the Update required screen sends them too). A function reads the
  minimum once a minute, so a change applies within it; a read that fails keeps the last one read
  (none in a new container) rather than refusing everyone. `GET /health` says it
  (`minimumAppVersion`), so the app shows **Update required** before it signs in; it compares
  versions as the backend does (`src/main/api/updateGate.ts`, `backend/src/lib/appVersion.ts`):
  as numbers, a prerelease before its version.
- **Errors** answer `{ "error": "<code>", "message": "<words, optional>" }` with the codes below;
  some add fields, as listed. API Gateway's own answers keep its shape: `401
  {"message":"Unauthorized"}`, `404 {"message":"Not Found"}`, `429 {"message":"Too Many Requests"}`
  (the stage's throttle).
- **Changes only add.** A field, once answered, keeps its name and meaning; new fields can appear
  in any answer, and the app ignores those it doesn't know. A change that can't be made that way is
  a new route. The one exception, before launch (2026-10-14): the emailed codes were dropped (the
  captain's decision), and with them `POST /devices/register`'s and `POST /sessions/lease`'s `code`
  and `resend`, their 202 answers, `codeSentTo`, `codeExpiresAt`, `POST /admin/testers`'s
  `addressApproval`, and the errors `device_pending`, `code_invalid`, `code_expired`,
  `code_attempts_exceeded`, `code_rate_limited`, `code_not_sent` and `email_unverified`. An app
  from before still works: its registration and takeover are answered 200 at once.
  The second, also before launch (2026-10-16): `POST /profiles/claim` needs `profile`, and `POST
  /runs` and `POST /trial/signups` need `fingerprint`, so a run is of a claimed person (aws-architecture.md,
  "Editing a profile into another person"); an app from before is refused them (`400 bad_request`)
  and updates.

## Error codes

| Status | `error` | When |
| --- | --- | --- |
| 400 | `bad_request` | A body or parameter isn't what the route takes |
| 400 | `terms_version_unknown` | `POST /terms` names a version that isn't the current one; `current` |
| 400 | `signature_invalid` | `POST /webhooks/stripe` without Stripe's valid signature |
| 400 | `tester_end_past` | `POST /admin/testers` with an `endsAt` that isn't ahead |
| 400 | `tester_email_invalid` | `POST /admin/testers` with an email the user pool won't take |
| 400 | `tester_is_owner` | `POST /admin/testers` with the owner's own email |
| 400 | `business_email_invalid` | `POST /admin/business` with an email the user pool won't take |
| 400 | `business_is_owner` | `POST /admin/business` with the owner's own email |
| 401 | `access_token_required` | An ID token, or a token without a subject, in place of an access token |
| 401 | `signed_out` | The token is from a sign-in the account's password reset ended (issued before its `signedOutAt`): the app signs out, saying the password was reset |
| 401 | `account_deleted` | Every route that reads the account, for a token of an account its owner deleted (`DELETE /account`), however new: the app signs out, saying so |
| 403 | `recent_sign_in_required` | `DELETE /account`, or `POST /account/email` with a new address, with a token whose sign-in didn't prove the password in the last 5 minutes (its `auth_time`); `maxAgeMinutes` |
| 400 | `email_syntax`, `email_no_domain`, `email_no_mail` | `POST /account/email` with an address of the wrong shape, or whose domain doesn't exist or takes no email (as the pre sign-up trigger checks one); `503 email_unchecked` where DNS didn't answer |
| 409 | `email_taken`, `email_unchanged` | `POST /account/email` with another account's address (as it is asked, or as its code is entered), or the account's own |
| 400 | `code_mismatch`, `code_expired` | `POST /account/email` with a code that isn't the latest emailed, or one past its time |
| 429 | `too_many_attempts` | `POST /account/email`, Cognito's limit of codes or tries reached: wait a few minutes; `502 code_not_sent` where its email couldn't be sent |
| 403 | `owner_cannot_delete` | `DELETE /account` for the owner's account |
| 403 | `terms_required` | The current terms aren't accepted; `current` |
| 403 | `account_disabled`, `account_expired`, `review_required` | The account's state, above; `account_expired` adds `reason` |
| 403 | `device_unregistered` | This sign-in hasn't registered the installation as one of the account's devices (or sent no `X-Installation-Id`): register it |
| 403 | `device_removed` | The device was removed from the account: this sign-in is over, and the app signs out |
| 403 | `session_required` | The route needs the session, and this installation doesn't hold it: take it (`POST /sessions/lease`) and ask again |
| 403 | `owner_required` | An owner route (`/admin/…`), from any account but the owner's |
| 403 | `billing_exempt` | `POST /billing/checkout` (and `POST /referrals/claim`) for an account that is never billed: the owner's, or a tester's while its grant runs (`neverBilled`, `backend/src/lib/accountState.ts`) |
| 403 | `business_not_invited` | `POST /billing/checkout` of `business` for an account with no open invitation to it: never invited, or its access ended by the owner |
| 404 | `device_not_found` | No such device on the account |
| 404 | `tester_not_found` | No tester of that user id |
| 404 | `account_not_found` | `POST /admin/accounts/{userId}/limits` for an account not in the user pool (or an id that isn't one) |
| 400 | `limits_owner` | `POST /admin/accounts/{userId}/limits` for the owner's own account, which has no limits |
| 404 | `business_not_found` | No Business invitation of that user id |
| 404 | `report_not_found` | `GET /admin/reports/{reportId}` for a report there is no longer (kept 90 days), or an id that isn't one |
| 413 | `report_too_large` | `POST /reports` or `/reports/signed-out` with a body past 256 KB; `maxBytes` |
| 413 | `outcomes_too_large` | `POST /site-outcomes` with a body past 64 KB; `maxBytes` |
| 404 | `site_request_not_found` | `POST /admin/site-requests/{domain}` for a domain no account asked for |
| 409 | `device_limit_reached` | The plan's devices are all in use; `maxDevices` |
| 409 | `swap_limit_reached` | No device removals left this month; `nextSwapAt` |
| 409 | `session_in_use` | Another installation holds the session; `heldBy` (its `label`, `platform`, `since`, `lastSeenAt`) |
| 409 | `session_taken_over` | Another installation took the session over from this one; `takenBy` (its `label`, `platform`, and `at`, when) |
| 409 | `profile_limit_reached` | The people the account covers (a tester's 2; no plan has a limit, unless the owner or an override set one) are all claimed; `max`, `swapsLeft`, `swapsPer30Days`, `nextSwapAt`, `replaceable` (whether a swap could give one up for this person). Answered to a save's claim (`draft`), the app doesn't save the details |
| 409 | `profile_swap_limit_reached` | `POST /profiles/claim` with `swap`, and no person swaps left in 30 days; `nextSwapAt` |
| 409 | `profile_not_claimed` | `POST /runs` or `POST /trial/signups` for a person (`fingerprint`) the account didn't claim: a profile edited into another person past the plan's. The app claims it first (`POST /profiles/claim`) |
| 403 | `site_outcomes_not_agreed` | `POST /site-outcomes` from an account that hasn't accepted the terms that say outcomes are sent (config/terms.json's `siteOutcomes`); `from` |
| 403 | `trial_signups_used` | `POST /trial/signups` for a new site once the trial's sign-ups are all taken; `trial` (its counts) |
| 409 | `no_billing_account` | `POST /billing/portal` for an account that never subscribed: it has no Stripe customer |
| 409 | `no_switch` | `GET /billing/switch` for an account with no Pro subscription on and renewing to move between monthly and yearly |
| 409 | `business_invited` | `POST /billing/checkout` of `pro` or `run`, or `GET /billing/switch`, for an account invited to OneProfile Business: its checkout is Business's |
| 409 | `business_is_tester` | `POST /admin/business` for a tester's account while its grant runs: end that first |
| 409 | `business_exists` | `POST /admin/business` for an account invited already, its access still running: change its price instead |
| 409 | `business_has_subscription` | `POST /admin/business` for an account with a subscription on (Pro's, paid ahead): invite it once it ends. Run can be invited |
| 409 | `business_ended` | `POST /admin/business/{userId}/price` for an invitation the owner ended |
| 409 | `business_changed` | `POST /admin/business/{userId}/price` when the invitation changed meanwhile (another change at once): look again |
| 409 | `plan_too_small` | `POST /billing/checkout` moving to a plan that allows fewer computers or people than the account has (Pro to Run with 2 computers, or to Pro with 3; no plan limits people); `plan`, `maxDevices`, `maxProfiles` (null: any number), and the account's `devices` and `profiles` |
| 402 | `payment_declined` | `POST /runs`: the run's charge was refused by the card's bank, so it doesn't start; `code` (Stripe's decline code) and `declineMessage`, the reason a customer may be told |
| 402 | `payment_method_missing` | `POST /runs`: the account has no card saved for OneProfile Run |
| 402 | `payment_needs_authentication` | `POST /runs`: the card's bank asks the customer to confirm the payment, which an off-session charge can't; `url` (Stripe's page for this run's payment) and `expiresAt`. Paid there, the same run id said again starts it |
| 404 | `run_not_found` | `POST /runs/{runId}/begin` or `/refund` for a run the account never started (or an id that isn't a UUID) |
| 409 | `run_refunded` | The run was refunded (or is being) before its first site started: it must not go on; `reason` |
| 409 | `run_ended` | `POST /runs` for a run given up with no money taken (its charge never finished, or its payment page closed unpaid) |
| 409 | `run_not_paid` | `POST /runs/{runId}/begin` for a run not charged: declined, or its charge not finished |
| 409 | `run_begun` | `POST /runs/{runId}/refund` for a run whose first site started: it isn't refunded |
| 429 | `reports_limit` | `POST /reports` or `/reports/signed-out` past the day's reports (UTC): 5 an account, 5 an installation, and signed out 10 a network and 100 from everyone; `limit` (`account`, `installation`, `network`, `signed-out`), `perDay`, `nextReportAt` (the next day's start) |
| 429 | `site_requests_limit` | `POST /site-requests` past the account's 5 a day (24 hours on from each); `perDay`, `nextRequestAt` (when it may ask again) |
| 429 | `site_outcomes_limit` | `POST /site-outcomes` past the account's 10,000 outcomes a UTC day; `perDay`, `nextAt` (the next day's start) |
| 400 | `computer_unidentified` | `POST /referrals/claim` without a machine key (`X-Machine-Key`) |
| 404 | `referral_code_unknown` | `POST /referrals/claim` with a code that is no account's |
| 409 | `referral_exists` | `POST /referrals/claim` for an account that entered a referral code already |
| 409 | `referral_too_late` | `POST /referrals/claim` for an account that chose a plan (a `SUBSCRIPTION` item) |
| 409 | `referral_own_code` | `POST /referrals/claim` with the account's own code |
| 409 | `referral_mutual` | `POST /referrals/claim` with the code of an account that entered this account's code |
| 409 | `referral_same_computer` | `POST /referrals/claim` with the code of an account used on a computer this one was, or this one is on |
| 404 | `promotion_not_found` | `POST /promotions/redeem` with a code that is none of the owner's; `POST /admin/promotions/{promotionId}/end` for one that isn't |
| 409 | `promotion_not_for_plan` | `POST /promotions/redeem` for an account not on OneProfile Run: Pro's and Business's codes are entered at checkout |
| 409 | `promotion_active` | `POST /promotions/redeem` while another code still takes something off the account's runs; `promotion` |
| 409 | `promotion_redeemed` | `POST /promotions/redeem` of a code the account redeemed before |
| 409 | `promotion_used_up` | `POST /promotions/redeem` of a code redeemed its most times, Stripe's and the runs' together |
| 409 | `promotion_ended` | `POST /promotions/redeem` of a code that expired or was ended |
| 409 | `promotion_code_taken` | `POST /admin/promotions` with a code an active promotion code in Stripe has already |
| 404 | `backup_version_not_found` | `GET /backup/versions/{versionId}` for a version the account's backup doesn't have (or no longer keeps) |
| 413 | `backup_too_large` | `POST /backup/upload` for more than `maxBytes` (32 MB) |
| 410 | `session_lost` | The lease renewed had run out and another installation took the session; `heldBy` |
| 426 | `update_required` | The app is older than the environment's minimum app version, or sent no `X-App-Version`; `minimumVersion`. Every route but `GET /health`, the webhook and the problem reports |
| 500 | `internal_error` | Anything else; the details are in the function's log, never in the answer |
| 503 | `catalog_unavailable` | `GET /sites` before any site catalog is published to the environment |

## Routes

### `GET /health`

Open. The backend answers, and says which environment and version it is, so the app can tell it
reached the backend its build was made for, and the oldest app version it serves
(`minimumAppVersion`, null for none: "Update required", above). Never refused for the app's version.

```json
200 { "status": "ok", "environment": "dev", "version": "0.1.0", "minimumAppVersion": null }
```

### `GET /me`

Token; `X-Installation-Id` and `X-Machine-Key` optional (without the installation, `device` and
`session` are left out; without the machine key, no trial can start). Who the caller is, and
everything the app shows about the account, as the backend works it out at this request, from the
account's items and its own clock (aws-architecture.md, "Account states"):

```json
200 {
  "userId": "8f1c…",
  "terms": { "current": "2026-11", "accepted": "2026-11", "documents": { "termsOfService": "https://d1….cloudfront.net/legal/terms-of-service.html", "privacyPolicy": "https://d1….cloudfront.net/legal/privacy-policy.html" } },
  "account": {
    "state": "TRIAL",
    "plan": "pro",
    "access": { "allowed": true, "reason": "trial" },
    "trial": { "plan": "pro", "startedAt": "2026-10-14T12:00:00Z", "signups": 30, "signupsUsed": 3, "signupsLeft": 27 },
    "subscription": null,
    "usage": null,
    "role": null,
    "tester": null
  },
  "entitlements": { "maxDevices": 2, "maxProfiles": null, "swapsPer30Days": 2 },
  "device": { "status": "ACTIVE", "swapsLeft": 2 },
  "session": { "state": "HELD", "leaseUntil": "2026-10-14T12:05:00Z" },
  "profiles": { "used": 1, "max": 1, "salt": "q5Yc…", "swapsPer30Days": 2, "swapsLeft": 2, "nextSwapAt": null }
}
```

Built: `userId`, `terms`, `account`, `entitlements`, `device`, `session` and `profiles`.

- `terms`: the current version, the one the account accepted (null for none), and where the
  documents are published, under the environment's downloads URL.
- `account.state`: one of `TRIAL`, `ACTIVE`, `PAST_DUE`, `CANCELLED`, `EXPIRED`, `DISABLED`, `OWNER`
  (the owner's account), `TESTER` (a tester's, while its grant runs). A new account with neither a
  trial nor a subscription is `EXPIRED`.
- `account.plan`: `pro` (OneProfile Pro), `run` (OneProfile Run) or `business` (OneProfile
  Business): Pro for a tester; Business for an account the owner invited to it, while the
  invitation runs, or whose subscription is Business's; else the subscription's, or else the
  trial's (always Pro); null with neither, and for the owner's, which has no plan. A subscription of
  a plan there is no more (Starter's) answers null, and its entitlements nothing.
- `account.access`: whether the account may use the app, and why; the same decision every later
  route makes (the account checks, above). `reason` is one of:

  | `allowed` | `reason` | When |
  | --- | --- | --- |
  | true | `owner` | The owner's account: whatever its trial or subscription say, only disabled stops it |
  | true | `tester` | A tester's, its grant running: over its trial or subscription |
  | true | `trial` | A trial with sign-ups left, or whose last was taken less than an hour ago (`TRIAL_FINISH_MINUTES`), so the sign-ups running then finish |
  | true | `subscription_active` | Paid |
  | true | `past_due_grace` | A renewal's payment failed less than 3 days ago (`graceEndsAt`) |
  | true | `cancelled_until_period_end` | Cancelled, its paid period still running |
  | false | `terms_required` | The current terms aren't accepted (checked first) |
  | false | `account_disabled` | An administrator turned the account off |
  | false | `trial_ended` | The trial's sign-ups are all used and its last one's hour is over, and there is no subscription |
  | false | `tester_ended` | The tester's grant ended or was cancelled, and there is no subscription or running trial |
  | false | `trial_used_on_this_computer` | No trial: this computer (`X-Machine-Key`) had one, on another account |
  | false | `computer_unidentified` | No trial: no machine key was sent |
  | false | `no_trial_or_subscription` | Neither (a later route, which starts no trial) |
  | false | `payment_past_due` | Unpaid for 3 days or more |
  | false | `subscription_ended` | Cancelled and its period over, or ended |
  | false | `business_invited` | Invited to OneProfile Business, and no Business subscription on (none yet, or one ended): its checkout, at the price agreed for it, is all it is offered. Over any trial or other plan it had |
  | false | `business_ended` | A Business subscription whose invitation no longer runs: the owner ended its access (at once, or at its period's end, now past) |

- `account.trial`, when there is one: its plan (`pro`), its start (the server's time), and its
  sign-ups (`POST /trial/signups`): how many it has (`signups`, 30), has taken (`signupsUsed`) and
  has left (`signupsLeft`, never fewer than 0). The clock never ends a trial: its sign-ups do. A
  trial from the 24-hour trial before has 30, none taken. Null otherwise.
- `account.subscription`, when there is one: its `status` (`ACTIVE`, `PAST_DUE`, `CANCELLED`,
  `EXPIRED`, as the payment provider's webhook writes it), `plan`, `interval` (how often it bills:
  `month`, or `year` for Pro yearly; `month` for an item written before yearly Pro, all monthly
  then; null for Run), `currentPeriodEnd` (null for
  Run, which has no period), `cancelAtPeriodEnd`, `graceEndsAt` (3 days from the first failed
  payment, for `PAST_DUE`; null otherwise), and `followedBy`: `run` for a Pro subscription the
  account moved to Run from (`CANCELLED`, on until `currentPeriodEnd`, then Run: from that time
  the answer is Run's, `ACTIVE`, though Stripe's event saying Pro ended may not have come yet),
  null otherwise. `discount`, for an `ACTIVE` subscription with a discount on its renewals from
  the next (a promo code taken at checkout, or a coupon the owner put on it in Stripe's
  Dashboard): `percentOff` (above 0, to 100: 100 is free) or `amountOffCents`, the other null, and
  `until`, the first renewal charged in full again (null: for good); null otherwise, and once none
  is left for the next renewal. `nextChargeCents`: what that next renewal, at `currentPeriodEnd`,
  charges, from Stripe's preview of its invoice (after the discount and any credit on the balance),
  for a subscription with a `discount`; null otherwise, or where the preview couldn't be read. For
  the Account card: "Pro plan · free until Nov 17, 2027 · next charge $0 on Nov 17".
  OneProfile Run is a card saved through Stripe and no subscription: `ACTIVE`,
  `plan` `run`, until the account moves to Pro. Null with neither.
- `account.usage`, on OneProfile Run (its card saved through Stripe): `runs`, the runs charged this
  calendar month (UTC) whose first site started (`POST /runs`, `POST /runs/{runId}/begin`; a new
  month counts from 0), and `centsPerRun` (5000), for the Account card ("2 runs this month · $100
  charged"). Stripe's payments are what is charged. Null on any other plan, for the owner's and a
  tester's, and for a test subscription the admin script set.
- `entitlements`: what the plan allows the account (the plan's limits with the account's own
  overrides, if support granted any); null with no plan. `maxProfiles` is null (any number) on
  every plan and the trial; a tester's are its own, 2 computers, 2 people and 2 swaps (the
  overrides over them). For the owner's account each is null: no limit at all.
- `account.role`: `owner`, `tester` (its grant running) or null; disabled, it is still said.
- `account.tester`, for an account the owner made a tester: `state` (`ACTIVE`, `ENDED` past its
  `endsAt`, `CANCELLED`), `grantedAt`, `endsAt` (null: until cancelled), `cancelledAt`. Null
  otherwise.
- `account.referral`, once the current terms are accepted (null before, and for the owner's):
  the account's referral `code` (8 of `ABCDEFGHJKMNPQRSTUVWXYZ23456789`, made at its first such
  `GET /me` and the same from then on, its `REFERRALCODE#` item naming the account) and its
  `link` (the environment's `billing/refer.html?code=<code>`, which says the code to enter and links
  the latest installers; null without a downloads URL); `referrals` and `earnedCents`, the credits
  its referrals earned ($50 each); `creditCents`, what is left of them, taken from the account's
  next charges; `referredBy`, the friend's code it entered and how that stands (`PENDING` until its
  first payment, then `CREDITED` or `REFUSED`), null for none; and `canEnterCode`: none entered and
  no plan chosen (no `SUBSCRIPTION` item), so `POST /referrals/claim` takes one.
- `account.promotion`: the promo code OneProfile Run's runs are charged with, while it takes
  something off (`POST /promotions/redeem`): `code`, `percentOff` or `amountOffCents`, `duration`
  (`once`: the next charged run; `repeating`: every run until `until`) and `months`; null for none.
- `account.usage.chargedCents`, on Run: what the month's runs were charged, after promo codes and
  credits (a month counted before them, each at Run's price).
- `GET /me` records the computer it is asked from (the machine key, keyed as a trial's computer
  is) on the account (`computers`), which a referral between two accounts on it is refused for.
- `account.business`, for an account the owner invited to OneProfile Business: `state` (as the
  owner's list has it, `GET /admin/business`), `priceCents` (its monthly price, from the next
  billing period where the owner just changed it), `invitedAt`, and `endsAt`, where the owner ended
  its access (at once, or at its paid period's end; null while they haven't). The owner's note is
  never answered here. Null otherwise.
- `device`, with `X-Installation-Id`: how the installation stands for this sign-in ("active device"
  above), one of `UNREGISTERED` (not registered by this sign-in: not a device of the account, one
  removed and signed in anew, or one another sign-in holds; each may register), `ACTIVE`, `REMOVED`
  (this sign-in's device was removed: the app signs out); and `swapsLeft`, the plan's removals left in 30 days
  (null for the owner's: no limit).
- `profiles`, once the current terms are accepted: the people claimed (`used`), the plan's (`max`, 1 on the trial, null for the owner's and on Run and Business),
  the account's random `salt` for profile fingerprints (`POST /profiles/claim`), made the first
  time it is asked for and the same from then on, and its person swaps of 30 days: `swapsPer30Days`,
  `swapsLeft` (null for the owner's: no limit) and, with none left, `nextSwapAt`.
- `session`, with `X-Installation-Id`: the account's session as this installation stands with it.
  `state` is one of `HELD` (by this installation, until `leaseUntil`), `HELD_ELSEWHERE` (by
  another, `heldBy` as `session_in_use` has it, and `takenOver: true` where it took it over from
  this one), `NONE` (no lease running). On OneProfile Business, `HELD` (with no `leaseUntil`) on
  every active device: each holds its own.

**The trial starts here.** The account's first `GET /me` with the current terms accepted, no trial
or subscription yet, not disabled, and neither the owner's nor ever a tester's (whose grant is its
access, and once ended, over) nor ever invited to OneProfile Business (whose checkout is all it is
offered), starts a trial of Pro's computers for 30 sign-ups (sign-up and
simple sign-up sites, for any number of profiles; prequalifications, hard pull applications and quotes need a plan), each taken as it
starts (`POST /trial/signups`): once an account, and once a computer, whichever account it is
signed in to.
Without an `X-Machine-Key` no trial starts (`computer_unidentified`); from a computer that had one,
none does (`trial_used_on_this_computer`), and nothing is written, so the same account signed in on
a computer that never had a trial gets its own. A trial, once started, is never started again.

For the owner's account:

```json
200 {
  "userId": "…",
  "account": { "state": "OWNER", "plan": null, "access": { "allowed": true, "reason": "owner" }, "trial": null, "subscription": null, "usage": null, "role": "owner", "tester": null },
  "entitlements": { "maxDevices": null, "maxProfiles": null, "swapsPer30Days": null },
  "device": { "status": "ACTIVE", "swapsLeft": null },
  "profiles": { "used": 3, "max": null, "salt": "…" }
}
```

and a tester's, until the end of Nov 30 in the owner's time zone:

```json
"account": { "state": "TESTER", "plan": "pro", "access": { "allowed": true, "reason": "tester" }, "role": "tester", "tester": { "state": "ACTIVE", "grantedAt": "2026-10-14T17:00:00Z", "endsAt": "2026-12-01T05:00:00Z", "cancelledAt": null }, … }
```

and an account the owner invited to OneProfile Business at $499 a month, before it subscribes:

```json
"account": { "state": "EXPIRED", "plan": "business", "access": { "allowed": false, "reason": "business_invited" }, "trial": null, "subscription": null, "role": null, "business": { "state": "INVITED", "priceCents": 49900, "invitedAt": "2026-10-15T18:00:00Z", "endsAt": null }, … },
"entitlements": { "maxDevices": null, "maxProfiles": null, "swapsPer30Days": null }
```

and once it has: `"state": "ACTIVE"`, `"access": { "allowed": true, "reason": "subscription_active" }`,
its `subscription` `plan` `business`, and `session` `{ "state": "HELD" }` on each of its computers.

Errors: `401`.

### `POST /terms`

Token. Accepts the terms of service and privacy policy: at sign-up (the required checkbox, sent
at the account's first sign-in), and again when `GET /me` shows a newer `terms.current`. The
backend records the version and its own time on the account, making the account the first time,
and a `TERMS#<version>` item kept as the record, with the installation (`X-Installation-Id`) and
a hash of the source network (its /24 or /48). Accepting a version again changes nothing and
answers as the first time, with the first `acceptedAt`. The version is `config/terms.json`'s.

```json
{ "version": "2026-11" }
200 { "terms": { "current": "2026-11", "accepted": "2026-11", "acceptedAt": "2026-11-01T01:30:00Z" } }
```

Errors: `400 terms_version_unknown` (with `current`), `400 bad_request`.

### `POST /devices/register`

Token, installation, the account checks. Registers the installation as a device of the account
for this sign-in, `ACTIVE` at once, within the plan's devices (`maxDevices`: Run 1, Pro 2; no
limit for the owner's account). Signing in with the account's password is the proof: no code is
emailed. Registering an `ACTIVE` device again only updates its `platform`, `appVersion`, `label`
and `lastSeenAt`.

```json
{ "platform": "darwin", "appVersion": "1.4.0", "label": "Sam's MacBook" }
200 { "device": { "installationId": "…", "status": "ACTIVE", "registeredAt": "…", "verifiedAt": "…", "lastSeenAt": "…", "label": "Sam's MacBook", "platform": "darwin", "appVersion": "1.4.0" } }
```

- `platform` is Node's `process.platform` (`[a-z0-9]{1,16}`), `appVersion` the app's (`[0-9A-Za-z.+-]{1,32}`);
  `label` is the computer's name, optional, kept to 64 characters without control characters.
- `verifiedAt` is when the device became `ACTIVE` for the sign-in it is bound to: the same as
  `lastSeenAt` in the answer that added it, so the app can say "This computer is added".
- The device is bound to the sign-in that registered it (the access token's `device_key`). From
  another sign-in, an `ACTIVE` device is taken by that sign-in (it takes no other of the plan's
  devices), and Cognito forgets the old one's device, so only one computer uses it. So is a
  `PENDING` one left from when a code was emailed (before 2026-10-14). A token without a
  `device_key` is `400 bad_request`.
- A removed installation signed in anew (another Cognito device) registers again, as a new one;
  from the sign-in that was removed, `403 device_removed`.
- One computer is one device. Each device keeps the computer it registers from (the app's
  `X-Machine-Key`, which the backend keys again with its own secret: `computer`, never answered).
  An installation new to the account (or a removed one signed in anew) from a computer one of the
  account's `ACTIVE` devices is on, as after the app is installed again or its data deleted,
  replaces that device in the same transaction: the old one `REMOVED` (with `replacedBy`) and
  signed out as `DELETE /devices/{installationId}` signs one out, the new one `ACTIVE`, the plan's
  devices taken as they were. It isn't refused for the plan's limit, nor is it one of the swaps. A
  device from before devices kept their computer is known by the trial it started on that
  computer, where it started one; otherwise it is another computer, as before.
- `ACTIVE` devices on the same computer as another (from before this) are tidied as any of the
  account's installations registers: the asking one is kept, or else the one seen last, the others
  `REMOVED` and signed out, using no swap.
- The limit is the registration's own condition (one `TransactWriteItems`, aws-architecture.md,
  access pattern 3): two installations registering at once can't both pass it.

Errors: `409 device_limit_reached` (`maxDevices`), `403 device_removed`, `400 bad_request`, the account checks.

### `GET /devices`

Token, the account checks. The account's devices that hold one of the plan's (removed ones
aren't listed), oldest first, the asking one marked `current`, and what the plan allows: its
devices, how many are taken, its removals in 30 days, how many are left and, with none left, when
the next frees up. For the owner's account `maxDevices`, `swapsPer30Days` and `swapsLeft` are null:
no limit. Any installation of the account may ask, so a computer refused for the limit
can see which to remove.

```json
200 {
  "devices": [{ "installationId": "…", "status": "ACTIVE", "label": "Sam's MacBook", "platform": "darwin", "appVersion": "1.4.0", "registeredAt": "…", "verifiedAt": "…", "lastSeenAt": "…", "current": true }],
  "limits": { "maxDevices": 2, "used": 1, "swapsPer30Days": 2, "swapsLeft": 1, "nextSwapAt": null }
}
```

Errors: `403 device_removed`, the account checks.

### `DELETE /devices/{installationId}`

Token, the account checks. Removes a device. An `ACTIVE` device's removal is one of the plan's
`swapsPer30Days` (2) in any 30 days (none for the owner's account, which answers `swapsLeft: null`);
a `PENDING` one's (left from before codes were dropped), which never was in use, isn't. At once its every request is refused (`403
device_removed`, its lease's renewals too), a session it held is freed for another computer, and
Cognito forgets its device (`AdminForgetDevice`), so its refresh token is refused: the app there is
signed out at its next request. Its phones are unpaired from it (each told, as `DELETE
/phone/pairs/{pairId}` tells it), its offer to pair one withdrawn, and its connections to the phone
relay closed. It may come back only by signing in again and registering, within the plan's
devices. Removing a removed device again answers as the first time, using no removal. One
transaction on the account's version (access pattern 4).

```json
200 { "device": { "installationId": "…", "status": "REMOVED", "removedAt": "…" }, "swapsLeft": 1 }
```

Errors: `404 device_not_found`, `409 swap_limit_reached` (`nextSwapAt`: when the oldest removal of
the 30 days leaves them), `403 device_removed`, the account checks.

### `POST /sessions/lease`

Token, active device, the account checks. The account's one session at a time
(aws-architecture.md, "Licensing and sharing", measure 3). Without `sessionId` it takes the
session; with the lease's `sessionId` it renews it. It is taken when no lease is running, and
renewed for the installation holding it, whichever of its processes asks: the app, a spool runner
and command-line runs share the installation's one lease, and none of their renewals conflicts with
another's (one conditional put, access pattern 8). The app renews every `renewEverySeconds` while it
runs; a lease not renewed runs out at `leaseUntil` (5 minutes), so a crashed app frees the session
by itself. The holding's `sessionId` stays while the installation keeps it; a process given another
takes the one answered.

```json
{}
200 { "session": { "sessionId": "c3d1…", "leaseUntil": "2026-10-14T12:05:00Z", "renewEverySeconds": 120 } }

{ "sessionId": "c3d1…" }
200 { "session": { "sessionId": "c3d1…", "leaseUntil": "2026-10-14T12:07:00Z", "renewEverySeconds": 120 } }
```

Held by another installation, `409 session_in_use` says which, and when it was last seen (the app
shows "In use on another computer"):

```json
409 { "error": "session_in_use", "heldBy": { "label": "Sam's MacBook", "platform": "darwin", "since": "2026-10-14T10:55:00Z", "lastSeenAt": "2026-10-14T11:59:00Z" } }
```

`410 session_lost`, with `heldBy`, is a renewal (`sessionId` sent) of a lease that ran out here and
was taken by another installation since.

**Taking it over** (the captain's decision: a second computer may; since 2026-10-14 with no
emailed code, its user asking). `{ "takeOver": true }` from an active device moves the session to
this installation at once: the lease put on condition that it is still the holding read (or none
is running), with `takenOverFrom` and `takenOverAt` recorded on it. When no lease is running, it
just takes it.

```json
{ "takeOver": true }
200 { "session": { "sessionId": "9a1b…", "leaseUntil": "2026-10-14T12:06:00Z", "renewEverySeconds": 120 } }
```

The installation it was taken from is told at its next renewal, or its next request on any route
that needs the session, until that lease ends: `409 session_taken_over`, with who took it and
when. The app there ends its runs after the step they are on, and shows why:

```json
409 { "error": "session_taken_over", "takenBy": { "label": "SAMS-WORK-PC", "platform": "win32", "at": "2026-10-14T12:01:00Z" } }
```

**OneProfile Business** (the captain's decision: several computers at once): while the account has
access, each of its active devices holds a session of its own. Every ask, with or without
`sessionId` or `takeOver`, answers `200` with this installation's own (`sessionId` the one sent,
or a new one), renewed as any lease is, and nothing is written: no other computer's can be in its
way, so `session_in_use`, `session_lost` and `session_taken_over` never come.

Errors: `409 session_in_use` (`heldBy`), `410 session_lost` (`heldBy`), `409 session_taken_over`
(`takenBy`), `400 bad_request`, `403 device_removed`, `403 device_unregistered`, the account
checks.

### `DELETE /sessions/lease`

Token, installation. Gives the session up, as the app quits or signs out, so another computer can
take it at once. Only the installation holding it, from the sign-in its device is bound to, can;
anything else changes nothing. `204`, also when this installation didn't hold it. No account
check (an expired account may still let go); a removed device's sign-in is `403 device_removed`.
Removing a device (`DELETE /devices/{installationId}`) frees a session it held too.

### `GET /sites`

Token, active device, session (`403 session_required`, which the app answers by taking the session
and asking again; `409 session_taken_over`). The site catalog published
now (aws-architecture.md, "Phase 6, as built"): its signed manifest, and where to download its
script for 5 minutes. The app checks `signature` (ECDSA P-256 over the SHA-256 of `manifest`'s
exact text, by the environment's KMS key) against the public key it is built with, reads the
manifest, and runs the script only once its size and SHA-256 are the manifest's. `version`,
`format`, `builtAt`, `sha256` and `size` repeat the manifest's, which is what counts.

The answer is also the authorization: from the server's time `authorizedAt`, the app may use its
copy of the catalog until `offlineUntil` (24 hours later) without reaching the backend again,
counted on its own clock from when the answer came.

```json
GET /sites
200 ETag: "20261014T164148Z-efaeb03955e5"
{
  "catalog": {
    "version": "20261014T164148Z-efaeb03955e5",
    "format": 1,
    "builtAt": "2026-10-14T16:41:48Z",
    "sha256": "efaeb03955e5…",
    "size": 871114,
    "manifest": "{\"format\":1,\"version\":\"20261014T164148Z-efaeb03955e5\",\"environment\":\"dev\",…}",
    "signature": "MEUCIQ…",
    "url": "https://prequalchecker-dev-catalogbucket-….s3.us-east-1.amazonaws.com/catalog/20261014T164148Z-efaeb03955e5/sites.js?X-Amz-…",
    "expiresAt": "2026-10-14T16:57:35Z"
  },
  "access": { "authorizedAt": "2026-10-14T16:52:35Z", "offlineUntil": "2026-10-15T16:52:35Z" }
}

GET /sites
If-None-Match: "20261014T164148Z-efaeb03955e5"
304 ETag: "20261014T164148Z-efaeb03955e5"
    X-Authorized-At: 2026-10-14T16:56:57Z
    X-Offline-Until: 2026-10-15T16:56:57Z
```

With `If-None-Match` naming the version published (the app's copy), it answers 304 with nothing to
download, and the authorization in the headers `X-Authorized-At` and `X-Offline-Until`. A version
is its build time and the start of its script's SHA-256, so a new catalog is a new version.

`manifest` holds `format` (the catalog format: the app takes only its own), `version`,
`environment` (the app takes only its own build's), `builtAt`, `sha256` (hex) and `size` of the
script, `sites` (how many), and `commit` (what it was built from).

Errors: `503 catalog_unavailable` (none published yet), the device and account checks. An app
refused here (any 401 or 403) has no sites until the backend lets the account have them again,
whatever its copy.

### `POST /profiles/claim`

Token, active device, session, the account checks. Claims a person against the plan's limit (Pro 2;
none on Run, whose each profile's runs are charged, on Business, nor for the owner's account: each answers `max: null`). `fingerprint` is derived on the computer (`src/main/api/profileService.ts`): scrypt (N
2^15, r 8, p 1, 32 bytes) of the profile's normalized identity (first and last name, letters only
in lower case without accents; date of birth; SSN's digits) with `GET /me`'s `profiles.salt`,
base64url (43 characters). The backend keys it again with the fingerprint secret (HMAC-SHA256)
before storing it as `PROFILE#<key>`, so the same person on another account (another salt) is an
unrelated key. `profile` is the app's code of the profile (`POST /runs`'s `profile`): the claim is
that profile's person from then on. Claiming one already claimed answers `new: false`
(`change: "same"`) and uses nothing. The app claims the profile's person before every run, and a
run (`POST /runs`) or trial sign-up (`POST /trial/signups`) of a person the account didn't claim is
refused, `409 profile_not_claimed`: so a profile edited into another person is a new person, one of
the plan's people, and past them refused.

- **A swap** (`swap: true`, the app's **Replace this person**): at the plan's limit, a person
  claimed before is given up for this one (`new: true`, `change: "swapped"`, the count as it was):
  the oldest the same profile claimed (the person it was before it was edited), else the oldest no
  profile of `keep` claimed last (`keep`: the codes of the app's other profiles on this computer,
  up to 50, whose people a swap never gives up; a profile deleted, another computer's, or a claim
  from before profiles were kept, may be). One of the plan's `swapsPer30Days` (2) in any 30 days,
  counted apart from device removals; with none left, `409 profile_swap_limit_reached`
  (`nextSwapAt`); with no person to give up, `409 profile_limit_reached` with `replaceable: false`.
  A swap asked where none is needed (the person claimed already, or the plan's people not all
  claimed) uses none.
- **A correction**: `anchor` is the fingerprint of the profile's date of birth and SSN alone
  (`oneprofile-person-anchor-v1|<date of birth>|<SSN>`, the same scrypt and salt), and `anchors`
  (up to 2) those of its name with its date of birth and with its SSN
  (`oneprofile-person-name-birth-v1|<first>|<last>|<date of birth>`,
  `oneprofile-person-name-ssn-v1|<first>|<last>|<SSN>`), sent with a whole identity. A claim of the
  same profile with another `fingerprint` and the same anchor, or one of the same anchors, is the
  same person with one of its name, date of birth and SSN corrected: its claim is moved to the new
  key (`new: false`, `change: "corrected"`, nothing used, even at the plan's limit), within the
  plan's `swapsPer30Days` corrections in any 30 days; past them it is a new person. A claim from
  before `anchors` were kept is given them at its next `change: "same"`.
- **A save's claim** (`draft: true`, docs/profile-limits.md): the app claims the profile's person as
  its details are saved, before they are written, and doesn't save them where it is refused. A new
  person it claims is kept a draft (`draft` on the `PROFILE#` item) until it runs: a claim without
  `draft` (a run's) of the same person, `POST /runs` or `POST /trial/signups` clears it. A claim
  moved (completed, corrected) stays a draft only while both are. A draft is what
  `POST /profiles/release` gives back.
- **A partial identity.** The date of birth and SSN are optional. A profile without them, or one of
  them, is claimed with `partial: true` by a fingerprint of its partial identity instead: first and
  last name as above, street and ZIP (letters and digits only, in lower case), and whichever of the
  date of birth and SSN it has (`partialIdentity`), named in `parts` (`dateOfBirth`, `ssn`; none for
  neither). The claim is kept marked partial. `replaces` (up to 3) are the same profile's partial
  fingerprints with less of them, sent as it gets more; where one of them is a partial claim the
  same profile made with strictly fewer `parts` than this one (a whole identity has both), that
  claim is moved to the new key (`new: false`, `change: "completed"`, nothing used, even at the
  plan's limit). A whole claim, another profile's or another account's is never moved, nor one
  with as many parts, so a partial claim is completed at most twice; and nothing named is given
  back.

```json
{ "fingerprint": "Jq3v…", "profile": "q5Yc0b5a4f7e3c1d4e2f9a", "anchor": "Hk2x…", "keep": ["Zt8w0b5a4f7e3c1d4e2f9a"] }
200 { "profile": { "new": true, "change": "new" }, "profiles": { "used": 1, "max": 2, "swapsLeft": 2, "swapsPer30Days": 2 } }
{ "fingerprint": "8kLz…", "profile": "q5Yc0b5a4f7e3c1d4e2f9a", "replaces": ["Pq0a…", "Wm4c…", "Hd7e…"], "anchor": "Hk2x…" }
200 { "profile": { "new": false, "change": "completed" }, "profiles": { "used": 1, "max": 2, "swapsLeft": 2, "swapsPer30Days": 2 } }
{ "fingerprint": "Rb9q…", "profile": "q5Yc0b5a4f7e3c1d4e2f9a", "anchor": "Mn4c…", "keep": ["Zt8w0b5a4f7e3c1d4e2f9a"] }
409 { "error": "profile_limit_reached", "max": 2, "swapsLeft": 2, "swapsPer30Days": 2, "nextSwapAt": null, "replaceable": true }
{ "fingerprint": "Rb9q…", "profile": "q5Yc0b5a4f7e3c1d4e2f9a", "anchor": "Mn4c…", "keep": ["Zt8w0b5a4f7e3c1d4e2f9a"], "swap": true }
200 { "profile": { "new": true, "change": "swapped" }, "profiles": { "used": 2, "max": 2, "swapsLeft": 1, "swapsPer30Days": 2 } }
```

Errors: `409 profile_limit_reached` (`max`, `swapsLeft`, `swapsPer30Days`, `nextSwapAt`,
`replaceable`), `409 profile_swap_limit_reached` (`max`, `swapsPer30Days`, `nextSwapAt`), `400
bad_request` (a fingerprint, profile code, `parts`, `anchor` or `anchors` with a partial one, more
than 2 `anchors`, `draft`, `swap` or `keep` that isn't one), the session, device and account checks.

### `POST /profiles/release`

Token, active device, session, the account checks. The profile `profile` (its code, as
`POST /profiles/claim` has it) was removed on the computer: its drafts, the people its saves
claimed that never ran, are given back (deleted, with as many of `activeProfiles`, in one
transaction), so a person saved but never run frees its place. A person that ran stays claimed,
so removing a profile and adding another never goes through people (a person swap alone gives one
up), as does one another profile claimed since. The app sends it after the profile is gone, having
first claimed the person for any other profile on the computer that is the same person. Served by
the claim's function; the plan isn't read.

```json
{ "profile": "q5Yc0b5a4f7e3c1d4e2f9a" }
200 { "released": 1, "profiles": { "used": 2 } }
```

Errors: `400 bad_request` (a profile code that isn't one), the session, device and account checks.

### `POST /admin/testers`

Token, active device, the account checks, session, owner. Makes the account of `email` a tester: free
Pro-level access (Pro's computers and swaps, and 2 people: a tester's own entitlements), never billed, until `endsAt` (an ISO 8601 time ahead, in
UTC), or with none until cancelled. An email with no account gets one (Cognito's `AdminCreateUser`,
its email verified) with a temporary password the backend makes (20 random characters of the
policy's kinds), and nothing is emailed (`MessageAction: SUPPRESS`): the answer carries it, once,
as `temporaryPassword`, for the owner to hand on (`invited: true`). It is kept nowhere else (not
the table, the audit or a log), and the app's sign-in asks to change it (`NEW_PASSWORD_REQUIRED`),
within the user pool's 3 days. An account already there, in use or invited before and never
signed in, is made a tester as it is, with no password (`invited: false`; `tester.signedIn` says
which): no function may set a password, so a new temporary one for a tester never signed in is the
operator's (deployment.md, section 14, `temporary-password`). The tester accepts the terms like
anyone, and gets no trial. `limits` (optional) sets how many people's profiles and computers it may
have, as `POST /admin/accounts/{userId}/limits` takes them; none given leaves them as they are. The
grant, its limits and its record (who, what, when, the limits: an `AUDIT` item) are written
together. Granting a tester again replaces its grant: a new end, or one cancelled given back. The
email is trimmed and taken in lower case, as sign-in is. The answer's `tester.limits` is as that
route answers them.

```json
{ "email": "tess@example.com", "endsAt": "2026-12-01T05:00:00Z", "limits": { "maxProfiles": 3, "maxDevices": "plan" } }
200 { "tester": { "userId": "7e57…", "email": "tess@example.com", "state": "ACTIVE", "signedIn": false, "grantedAt": "2026-10-14T17:00:00Z", "endsAt": "2026-12-01T05:00:00Z", "cancelledAt": null, "limits": { "maxProfiles": 3, "maxDevices": 2, "set": { "maxProfiles": 3, "maxDevices": "plan" }, "defaults": { "maxProfiles": 2, "maxDevices": 2 }, "profiles": 0, "computers": 0 } }, "invited": true, "temporaryPassword": "kQ7#vHn2-pXw9Rt4=mZa" }
```

Errors: `403 owner_required`, `400 tester_end_past`, `400 tester_email_invalid`, `400
tester_is_owner`, `400 bad_request`, the device and account checks, `403 session_required`, `409 session_taken_over`.

### `GET /admin/testers`

Token, active device, the account checks, session, owner. Every tester the owner made, newest grant first,
running, ended or cancelled, each with its email from the user pool (null for an account no longer
there; the table keeps none) and whether it has signed in yet (`signedIn: false`: its invite's
temporary password still unused), and its `limits`. Listed from an index, which can lag a write by
a moment: the app keeps the row a `POST` or `DELETE` answered over the listed one. `defaults` is a
new tester's limits with none set (a tester's own: 2 people, 2 computers), for the invite's Plan
default.

```json
200 { "testers": [{ "userId": "7e57…", "email": "tess@example.com", "state": "ACTIVE", "signedIn": true, "grantedAt": "…", "endsAt": null, "cancelledAt": null, "limits": { … } }], "defaults": { "maxProfiles": 2, "maxDevices": 2 } }
```

Errors: `403 owner_required`, the device and account checks, `403 session_required`, `409 session_taken_over`.

### `DELETE /admin/testers/{userId}`

Token, active device, the account checks, session, owner. Cancels a tester's grant, and records it. Its
access ends at its next request (`403 account_expired`, `tester_ended`); the account stays, signed
in, so the app can say why. Cancelling one cancelled before answers as the first time, recording
nothing.

```json
200 { "tester": { "userId": "7e57…", "email": "tess@example.com", "state": "CANCELLED", "signedIn": true, "grantedAt": "…", "endsAt": null, "cancelledAt": "2026-10-14T18:00:00Z" } }
```

Errors: `404 tester_not_found`, `403 owner_required`, the device and account checks, `403 session_required`, `409 session_taken_over`.

### `POST /admin/accounts/{userId}/limits`

Token, active device, the account checks, session, owner (docs/profile-limits.md). Sets how many
people's profiles (`maxProfiles`) and computers (`maxDevices`) the account may have, over its
plan's or a tester's own, in its `ENTITLEMENTS` item, which every request of the account reads: a
whole number from 1 to 999, `null` for any number, or `"plan"` to remove the override (the plan's,
or a tester's own, then). Both are given; the account's swaps stay as they are. Any account in the
user pool but the owner's own: a tester's, a Business account's, or a customer's on any plan,
before or after it subscribes (the override is the account's, not its plan's: it stays if its
plan changes). A limit below what the account has keeps every person and computer it has usable,
and lets no new one in until it is under the limit. The change and its record (an `AUDIT` item,
`limits.set`: who, when, the limits as set, `"none"` for any number) are written together. Served
by the testers' `DELETE`'s function.

The answer's `limits` (as each owner list's rows have them): what applies now (`maxProfiles`,
`maxDevices`; `null` for any number), what was set (`set`), what applies with none set
(`defaults`), and what the account has: its people claimed on every computer (`profiles`) and its
`ACTIVE` computers (`computers`). An account with no plan (lapsed, or nothing started) has its
overrides alone.

```json
{ "maxProfiles": 5, "maxDevices": "plan" }
200 { "account": { "userId": "7e57…", "email": "tess@example.com", "limits": { "maxProfiles": 5, "maxDevices": 2, "set": { "maxProfiles": 5, "maxDevices": "plan" }, "defaults": { "maxProfiles": 2, "maxDevices": 2 }, "profiles": 3, "computers": 1 } } }
```

Errors: `404 account_not_found`, `400 limits_owner`, `400 bad_request`, `403 owner_required`, the
device and account checks, `403 session_required`, `409 session_taken_over`.

### `POST /admin/business`

Token, active device, the account checks, session, owner. Invites the account of `email` to
OneProfile Business (aws-architecture.md, "OneProfile Business, as built"): any number of
computers, people and swaps, several computers in use at once, at `priceCents` US cents a month
(a whole number, 100 or more: $1, up to Stripe's $999,999.99), with the owner's own `note` (up
to 200 characters; never shown to the account). An email with no account gets one as a tester's
invite does: Cognito's `AdminCreateUser`, its email verified, nothing emailed, and its temporary
password answered once (`invited: true`, `temporaryPassword`) for the owner to hand on, kept
nowhere else. An account already there is invited as it is (`invited: false`). Stripe is then
given a monthly price of the account's own, on Business's product (`oneprofile-business`), its
lookup key `oneprofile-business-<userId>`, its metadata naming the account; the invitation (a
`BUSINESS` item with the price and its id) and its record (an `AUDIT` item: who, when, the price,
never the password) are written together, with `limits` (optional, as for a tester's invite:
Plan default is Business's, any number of each). The account starts no trial, and from its next request
is offered Business alone (`GET /me`'s `business_invited`) until it subscribes. An ended
invitation is replaced, its price archived.

```json
{ "email": "ops@acme-lending.example", "priceCents": 49900, "note": "Acme Lending, 12 seats", "limits": { "maxProfiles": 12, "maxDevices": "plan" } }
200 { "business": { "userId": "b000…", "email": "ops@acme-lending.example", "signedIn": false, "state": "INVITED", "priceCents": 49900, "note": "Acme Lending, 12 seats", "invitedAt": "2026-10-15T18:00:00Z", "periodEnd": null, "endedAt": null, "endsAt": null }, "invited": true, "temporaryPassword": "R4v#tQ9m-Lp2Xw7=nKs" }
```

Errors: `400 bad_request`, `400 business_email_invalid`, `400 business_is_owner`, `409
business_is_tester` (a running tester's: end that first), `409 business_exists` (invited already,
its access still running), `409 business_has_subscription` (Pro's subscription on, paid ahead: invite
it once it ends; an account on Run may be invited, as Business's checkout takes Run's place), `403
owner_required`, the device and account checks, `403 session_required`, `409 session_taken_over`.

### `GET /admin/business`

Token, active device, the account checks, session, owner. Every account the owner invited to
Business, newest invitation first, each with its email from the user pool and whether it has signed
in, its price and note, and how it stands (`state`):

| `state` | When |
| --- | --- |
| `INVITED` | The invitation runs, and no Business subscription is on: not paid yet, or cancelled and its period over |
| `ACTIVE` | Its Business subscription is paid |
| `PAST_DUE` | A renewal's payment failed: the 3 days' grace as Pro's, then no access until paid |
| `CANCELLED` | The owner ended its access (`endedAt`, until `endsAt`), or the account cancelled its subscription in Stripe's portal, its paid period running on to `periodEnd` |

`periodEnd` is the Business subscription's paid period's end while one is on (its renewal, or a
cancelled one's end), as the table has it; `limits` as `POST /admin/accounts/{userId}/limits`
answers them, and `defaults` a new account's with none set. Listed from an index, which can lag a
write by a moment: the app keeps the row a change answered over the listed one.

```json
200 { "business": [{ "userId": "b000…", "email": "it@brightpath.example", "signedIn": true, "state": "ACTIVE", "priceCents": 125000, "note": "BrightPath Credit", "invitedAt": "…", "periodEnd": "2026-11-15T18:04:00Z", "endedAt": null, "endsAt": null }] }
```

Errors: `403 owner_required`, the device and account checks, `403 session_required`, `409 session_taken_over`.

### `POST /admin/business/{userId}/price`

Token, active device, the account checks, session, owner. Changes a Business account's monthly price
from its next billing period: Stripe is given a new price of the account's own (the lookup key
moved to it), the invitation and its record are written together, and a Business subscription on is
moved to the new price with nothing prorated (the period paid for stays as it was), the old price
archived. Before the account subscribes, its checkout is of the new price. The same price again
changes nothing, but puts a subscription on it, should moving it have failed the first time.

```json
{ "priceCents": 59900 }
200 { "business": { "userId": "b000…", "state": "ACTIVE", "priceCents": 59900, "periodEnd": "2026-11-15T18:04:00Z", … } }
```

Errors: `404 business_not_found`, `409 business_ended` (the owner ended its access: invite it again
for a new price), `409 business_changed` (another change at once), `400 bad_request`, `403
owner_required`, the device and account checks, `403 session_required`, `409 session_taken_over`.

### `POST /admin/business/{userId}/end`

Token, active device, the account checks, session, owner. Ends a Business account's access, `when`
`period_end` or `now`:

- `period_end`: its Business subscription is set to end when its paid period does, nothing prorated,
  and its access runs until then (`endsAt`); renewing it in Stripe's portal meanwhile is undone by
  the webhook, which sets it to end then again.
- `now`: its subscription is cancelled at once, nothing prorated or refunded (a refund the terms
  owe, for an end that isn't for a breach, is the owner's to give in Stripe's Dashboard), and its
  access ends at its next request (`403 account_expired`, `business_ended`).
- An invitation with no Business subscription on ends now, whichever is asked.

The end and its record are written together, and the account's price is archived, so no checkout
of it can be made. Once its access is over the account may subscribe to Pro or Run like anyone,
though it gets no trial. Ending one ended answers as it is, and so does ending at the period's end
one ending then already; one ending at the period's end may still be ended now.

```json
{ "when": "period_end" }
200 { "business": { "userId": "b000…", "state": "CANCELLED", "periodEnd": "2026-11-15T18:04:00Z", "endedAt": "2026-10-20T09:00:00Z", "endsAt": "2026-11-15T18:04:00Z", … } }
```

Errors: `404 business_not_found`, `400 bad_request`, `403 owner_required`, the device and account
checks, `403 session_required`, `409 session_taken_over`.

### `GET /admin/overview`

Token, active device, the account checks, session, owner. The owner's figures (aws-architecture.md,
"The Admin dashboard, as built"), from one read of the whole table and the user pool's listing:

- `accounts`: every account in the user pool (and any the table has that the pool no longer does),
  `total`, and how many there are `byState` and `byPlan`, as `GET /admin/customers` says each.
- `newAccounts`: how many signed up each day of the last 30 (UTC, today's included), oldest first,
  by the user pool's creation time.
- `revenue`: `monthlyCents`, what the Pro and Business subscriptions paid now (`ACTIVE`, not past
  due or cancelled) bill a month, and each plan's `subscriptions` and `monthlyCents`; each
  subscription at the amount Stripe bills it (its prices' monthly amounts: a yearly one's twelfth),
  `amountsFrom: "stripe"`; Stripe unreachable, at Pro's price now and each Business account's agreed
  price, `amountsFrom: "backend"`. `run`: OneProfile Run's runs charged this calendar month (UTC,
  `month`) whose charge stands (`paid` or `begun`: not refunded or declined, and no retry), their
  `charges` and `chargedCents`, from the backend's run records.

```json
200 { "accounts": { "total": 64, "byState": { "NEW": 4, "TRIAL": 17, "ACTIVE": 26, … }, "byPlan": { "trial": 17, "pro": 18, "run": 8, … } }, "newAccounts": [{ "day": "2026-09-16", "count": 0 }, …], "revenue": { "monthlyCents": 493200, "pro": { "subscriptions": 16, "monthlyCents": 318400 }, "business": { "subscriptions": 2, "monthlyCents": 174800 }, "run": { "month": "2026-10", "charges": 23, "chargedCents": 115000 }, "amountsFrom": "stripe" } }
```

Errors: `403 owner_required`, the device and account checks, `403 session_required`, `409 session_taken_over`.

### `GET /admin/runs`

Token, active device, the account checks, session, owner. What the backend records of runs, each
of the last 30 days (UTC, oldest first), from one read of the whole table: OneProfile Run's runs
started (`runStarted`, by each one's `startedAt`; its free retries apart, `runRetries`) and charged
(`runCharged`, whose charge stands, by when it was paid), and the trial's sign-ups taken
(`trialSignups`, by `takenAt`); and over the 30 days the same, with what the charges came to
(`chargedCents`) and how many of the runs started were `refunded` or `declined`. No other plan's
runs are recorded (`POST /runs` writes nothing for them); how each site went is `?view=sites`'s.

```json
200 { "days": [{ "day": "2026-09-16", "runStarted": 0, "runRetries": 0, "runCharged": 0, "trialSignups": 2 }, …], "totals": { "runStarted": 42, "runRetries": 5, "runCharged": 39, "chargedCents": 195000, "refunded": 2, "declined": 1, "trialSignups": 104 } }
```

**`GET /admin/runs?view=sites`** (`&test=true` for the test runs'): the Site problems panel, from
the site outcomes the apps sent (`POST /site-outcomes`), a query of their partition rather than the
whole table: `since` (the first of the `days`, 30, UTC), the `totals` of every site that ran
(`sites`, and its runs `made`, `exists` (an account there already), `ready` (a hard-pull
application filled for the user to submit), `skipped`, `failed` and `needsYou`), and `sites`, at
most 200: each site that went much worse than usual (`changed`: its last 3 days' runs made or found
an account, or filled an application for the user to submit, at least 30 points less often than the 27 days before,
with 3 runs and 10 runs in them at least), the most first, then each with problems in the last 7
days, those with the most failures (`failed` and `skipped`) first. Each has its counts for the
`week`, the `recent` 3 days and its `usual`, `recentRate` and `usualRate` (the share made or
found, null for none), the week's `categories` (most first), its latest `samples` (up to 5, newest
first: `at`, `kind`, `category`, `reason`, `appVersion`, `platform`, `catalog`), `lastProblemAt`
and `lastCatalog` (the catalog its latest run came from).

```json
200 { "test": false, "since": "2026-09-29", "days": 30, "totals": { "made": 812, "exists": 17, "ready": 0, "skipped": 21, "failed": 64, "needsYou": 38, "sites": 143 }, "sites": [{ "siteId": "acme-signup", "week": { "made": 2, "exists": 0, "ready": 0, "skipped": 0, "failed": 9, "needsYou": 0 }, "recent": { … }, "usual": { … }, "recentRate": 0.1, "usualRate": 0.95, "changed": true, "categories": [{ "category": "page-changed", "count": 8 }], "samples": [{ "at": "2026-10-28T13:00:00Z", "kind": "failed", "category": "page-changed", "reason": "Couldn't find the \"…\" button", "appVersion": "1.3.7", "platform": "darwin", "catalog": "20261027T120000Z-3fa9c2b41d07" }], "lastProblemAt": "2026-10-28T13:00:00Z", "lastCatalog": "20261027T120000Z-3fa9c2b41d07" }] }
```

Errors: `403 owner_required`, the device and account checks, `403 session_required`, `409 session_taken_over`.

### `GET /admin/customers`

Token, active device, the account checks, session, owner. Every account in the user pool, newest
first, with its `email` and `createdAt` (the user pool's; the table keeps no email), `signedIn`
(false while a temporary password the owner handed on is unused), and from the table its `state`,
`plan`, `computers` (its `ACTIVE` devices), `lastSeenAt` (when any of its computers was last
seen) and `limits` (as `POST /admin/accounts/{userId}/limits` answers them, from the same read: its
`ENTITLEMENTS` item and the plans' `PLAN#` items). An account the table has and the user pool
doesn't is listed with no email.

| `state` | When |
| --- | --- |
| `NEW` | Signed up, the terms never accepted: nothing started |
| `TRIAL`, `ACTIVE`, `PAST_DUE`, `CANCELLED`, `EXPIRED`, `DISABLED`, `TESTER`, `OWNER` | As `GET /me`'s `account.state` |
| `INVITED` | Invited to OneProfile Business and not subscribed (to its own requests, `EXPIRED`, `business_invited`) |

`plan` is `trial`, `pro`, `run` or `business` (a paid, past due or cancelled one's, a running
trial's, an invited Business account's), `tester`, `owner`, or `none` (expired, disabled, or
nothing started).

```json
200 { "customers": [{ "userId": "c000…", "email": "jordan@example.com", "createdAt": "2026-10-15T09:12:00Z", "signedIn": true, "state": "TRIAL", "plan": "trial", "computers": 1, "lastSeenAt": "2026-10-15T09:30:00Z" }] }
```

Errors: `403 owner_required`, the device and account checks, `403 session_required`, `409 session_taken_over`.

### `POST /site-requests`

Token, active device, the account checks, session. The account suggests a site to add: its `name`
(1 to 80 characters), its `url` (http or https, up to 300, with a site's host: no IP address or
bare name; typed without `https://` it is taken as https) and an optional `note` (up to 300).
Control characters and runs of spaces become one space. The request is kept with the account and
its time, counted under its domain (the URL's host in lower case, without `www.`) once an account:
asking for a domain again changes the account's request of it (`again: true`). An account may make
5 a day, 24 hours on from each, again or not (`429 site_requests_limit`). Nothing of a profile is
sent or kept.

```json
{ "name": "Acme Outdoor", "url": "acme-outdoor.com/signup", "note": "Their store card has 10% off" }
201 { "request": { "name": "Acme Outdoor", "url": "https://acme-outdoor.com/signup", "domain": "acme-outdoor.com", "note": "Their store card has 10% off", "at": "2026-10-15T18:00:00Z" }, "again": false, "left": 4 }
```

Errors: `400 bad_request`, `429 site_requests_limit`, the device and account checks, `403 session_required`, `409 session_taken_over`.

### `GET /admin/site-requests`

Token, active device, the account checks, session, owner. Every domain customers asked for, those
asked for by the most accounts first, then the most recently asked: its `name` (the first
request's), `status` (`new` until the owner sets it), `count` (the accounts that asked), `firstAt`,
`lastAt` and `statusChangedAt`; and its `requests`, newest first, each with the account's `email`
from the user pool (null for one no longer in it).

```json
200 { "domains": [{ "domain": "acme-outdoor.com", "name": "Acme Outdoor", "status": "new", "count": 3, "firstAt": "…", "lastAt": "…", "statusChangedAt": null, "requests": [{ "userId": "c000…", "email": "jordan@example.com", "name": "Acme Outdoor", "url": "https://acme-outdoor.com/signup", "note": "…", "at": "…" }] }] }
```

Errors: `403 owner_required`, the device and account checks, `403 session_required`, `409 session_taken_over`.

### `POST /admin/site-requests/{domain}`

Token, active device, the account checks, session, owner. Sets a domain's `status`: `new`,
`planned`, `added` or `declined`, the owner's own record of what they decided (the accounts that
asked aren't told). Another request of it keeps the status.

```json
{ "status": "planned" }
200 { "domain": { "domain": "acme-outdoor.com", "name": "Acme Outdoor", "status": "planned", "count": 3, "firstAt": "…", "lastAt": "…", "statusChangedAt": "2026-10-15T18:05:00Z" } }
```

Errors: `404 site_request_not_found`, `400 bad_request`, `403 owner_required`, the device and account checks, `403 session_required`, `409 session_taken_over`.

### `POST /reports`

Token, nothing more: no account, device or session checks, and no `426 update_required`, so a
problem can be reported from any screen (the sign-in and account screens, the in-use screen, Update
required). The app's problem report: an optional `note` (up to 2000 characters), the `app` (its
`version` and `platform`, `darwin`, `win32` or `linux`, and optionally `environment`, `build`,
`arch` and `os`), and up to 8 `logs`, each a file's `name` (`*.log`) with its `text` and whether it
was `truncated` to its last part; the body up to 256 KB. The app scrubs the note and logs before
sending them (aws-architecture.md, "Problem reports, as built"): no profile value, password, code,
email's contents, token or key. Kept whole for 90 days, with the account and installation
(`X-Installation-Id`, or the body's `installationId`) and the time; control characters but newlines
and tabs are taken out. Each UTC day, 5 an account and 5 an installation (`429 reports_limit`). Never
logged, nor emailed to anyone.

```json
{ "note": "The Acme sign-up stopped at the code step", "app": { "version": "1.2.9", "environment": "prod", "build": "customer", "platform": "darwin", "arch": "arm64", "os": "macOS 15.6" }, "logs": [{ "name": "errors.log", "text": "2026-10-17T21:45:46.412Z GET /sites couldn't reach the backend (ENOTFOUND)\n", "truncated": false }] }
201 { "report": { "reportId": "3f2a9c1b-…", "at": "2026-10-17T21:46:00Z" } }
```

Errors: `400 bad_request`, `401 access_token_required`, `413 report_too_large`, `429 reports_limit`.

### `POST /reports/signed-out`

Open: the same report from an app with no account signed in (or whose sign-in's token the API no
longer takes), with the installation's `installationId` (its random UUID) in the body, required.
Each UTC day, 5 an installation, 10 a network (a hash of the address's /24 or /48) and 100 from
everyone signed out (`429 reports_limit`).

```json
{ "note": null, "app": { "version": "1.2.8", "platform": "win32" }, "logs": [], "installationId": "0b5a4f7e-3c1d-4e2f-9a8b-7c6d5e4f3a2b" }
201 { "report": { "reportId": "8c41d7e0-…", "at": "2026-10-17T21:46:00Z" } }
```

Errors: `400 bad_request`, `413 report_too_large`, `429 reports_limit`.

### `GET /admin/reports`

Token, active device, the account checks, session, owner. The newest 200 problem reports, newest
first: `reportId`, `at`, `userId` and the account's `email` from the user pool (both null for one
sent signed out; the email null for an account no longer in it), `installationId`, the app's
`version`, `environment`, `platform` and `os`, the `note`, `bytes` and the `logs`' names.

```json
200 { "reports": [{ "reportId": "3f2a9c1b-…", "at": "…", "userId": "c000…", "email": "jordan@example.com", "installationId": "0b5a…", "version": "1.2.9", "environment": "prod", "platform": "darwin", "os": "macOS 15.6", "note": "…", "bytes": 4210, "logs": ["errors.log", "updates.log"] }] }
```

Errors: `403 owner_required`, the device and account checks, `403 session_required`, `409 session_taken_over`.

### `GET /admin/reports/{reportId}`

Token, active device, the account checks, session, owner. A report whole, as kept: `reportId`,
`at`, `received` (the backend's environment), `userId`, `installationId`, `note`, `app` and `logs`.

```json
200 { "report": { "reportId": "3f2a9c1b-…", "at": "…", "received": "prod", "userId": "c000…", "installationId": "0b5a…", "note": "…", "app": { "version": "1.2.9", "environment": "prod", "build": "customer", "platform": "darwin", "arch": "arm64", "os": "macOS 15.6" }, "logs": [{ "name": "errors.log", "text": "…", "truncated": false }] } }
```

Errors: `404 report_not_found`, `403 owner_required`, the device and account checks, `403 session_required`, `409 session_taken_over`.

### `POST /site-outcomes`

Token and the account's terms, nothing more: no other account, device or session checks, and no
`426 update_required` (an older app's outcomes say the same). Only from an account that accepted
the privacy policy that says outcomes are sent, config/terms.json's `siteOutcomes` (2026-12) or a
later version: otherwise `403 site_outcomes_not_agreed` with `from`, that version, which an app
from before it (1.3.8, sending from dev and staging) gets and drops. A customer's app says how its runs' sites ended (aws-architecture.md,
"Site outcomes, as built"): the `app`'s `version` and `platform`, whether these are `test` runs'
(the app's test mode, which submits nothing: kept apart), and 1 to 50 `outcomes`, each a site's
`siteId` (its file's name), the `catalog`'s version it ran from (or null), its `kind` (`made`,
`account-exists`, `ready` (a hard-pull application filled for the user to submit, which the app
never does: the site worked), `skipped`, `failed`, `needs-you`) and, for a kind that made no
account and isn't `ready`, its
`category` (`bot-check`, `blocked`, `access-denied`, `spam-filter`, `timeout`, `network`,
`page-changed`, `code`, `question`, `review`, `error`) and optionally its `reason` (up to 400
characters, kept as at most 200). The app scrubs the reason first (no profile value, email, code,
page text, or link's path or query); the backend takes out text in double quotes, email
addresses, links' paths and queries and runs of 4 digits or more again. Nothing names the account,
profile or run: each outcome is added to its site's counts for the UTC day, with a few of its
latest reasons, kept 30 days. Each UTC day, 10,000 outcomes an account (`429 site_outcomes_limit`),
counted in an item of its own kept two days. Its reasons are never logged.

```json
{ "app": { "version": "1.3.7", "platform": "darwin" }, "test": false, "outcomes": [{ "siteId": "acme-signup", "catalog": "20261027T120000Z-3fa9c2b41d07", "kind": "failed", "category": "page-changed", "reason": "Couldn't find the \"…\" button" }, { "siteId": "zen-signup", "catalog": "20261027T120000Z-3fa9c2b41d07", "kind": "made" }] }
202 { "accepted": 2 }
```

Errors: `400 bad_request`, `401 access_token_required`, `403 site_outcomes_not_agreed`, `413 outcomes_too_large`, `429 site_outcomes_limit`.

### `POST /billing/checkout`

Token; the current terms accepted (`403 terms_required`), not turned off (`403
account_disabled`), and not an account that is never billed, the owner's or a running tester's
(`403 billing_exempt`). Not the other account checks: an account whose trial or subscription is over
may choose a plan, from any of its computers. Where the app's Subscribe and Switch buttons lead,
opened in the browser. `plan` is `pro`, `run` or `business`; `interval`, `month` (where none is
given) or `year`, is how often Pro is billed: `year` is Pro's alone.

OneProfile Business is by the owner's invitation alone: `business` for an account with no open
invitation (never invited, or its access ended by the owner) is `403 business_not_invited`,
whatever the app sends, and an account with one is offered Business alone (`pro` or `run`: `409
business_invited`).

```json
{ "plan": "run" }
{ "plan": "pro", "interval": "year" }
200 { "url": "https://checkout.stripe.com/c/pay/cs_test_…", "opens": "checkout" }
200 { "url": "https://billing.stripe.com/p/session/…", "opens": "portal" }
```

- A Stripe Checkout page for the account's own Stripe customer, made at its first checkout with
  its verified email (for receipts) and its user id, and linked to the account
  (`providerCustomerId`, found by GSI1); the account's user id as its `client_reference_id`. Any
  of the customer's checkouts still open are closed first, so only one can be completed. For
  `pro`: subscribing to Pro's price for `interval`, found by its lookup key:
  `oneprofile-pro-monthly-199` ($199 a month, paid ahead; the subscriptions on its $59.95 price
  before, `oneprofile-pro-monthly`, archived, stay on it, still Pro's), or for `year`
  `oneprofile-pro-yearly-699` ($699 a year, paid ahead). For `run`: saving a card (setup mode, cards only, Link hidden), nothing
  charged and no subscription; the page says each run is charged $50 per profile as it starts.
  For `business`: subscribing to the account's own monthly price, its invitation's (`priceId`),
  paid ahead as Pro's; once paid, it takes the place of Run, should the account be on it.
- On `plan` already (Stripe's word for Pro: a subscription of the customer's on; the table's for
  Run), moving to Run already (a Pro subscription `followedBy` Run), or with Pro not paid up (past
  due or unpaid: its payment to fix first): the customer portal's home page.
- Pro the other way, monthly to yearly or yearly to monthly, for a Pro subscription on (`active`)
  and renewing (not set to end, nor moving to Run): the customer portal's confirmation of the
  move of its item to Pro's price for `interval` (a `subscription_update_confirm` flow, coming back
  to `done.html`). The portal makes it at once, starting a new billing period then
  (`billing_cycle_anchor: now`), invoiced then (`always_invoice`): monthly to yearly charges $699
  less the unused part of the month, and the year runs from the move; yearly to monthly credits the
  unused part of the year to the customer's balance, which pays the first month from the move and
  the monthly charges after. The same move is in the portal's own page too (Manage), between Pro's
  two prices alone. What it comes to is `GET /billing/switch`'s, below, which the app shows first.
- A move between the plans: Pro (paid up) to Run is Run's checkout, which saves the card; once it
  is saved, the webhook sets Pro to end at its period's end, nothing prorated or refunded, and Run
  follows it then. Run to Pro is Pro's checkout; once Pro is paid for, it takes Run's place
  (Run has nothing to end). A move to a plan whose computers or people the account has more of is
  refused first, `409 plan_too_small`: Pro to Run with 2 computers (one is to be removed first),
  or to Pro with 3. No plan limits people.
- Checkout comes back to `<downloadsUrl>/billing/success.html` or `cancel.html`: pages saying to
  return to the app. Nothing here changes what the account may do: only the webhook does.

Errors: `400 bad_request` (a plan that isn't `pro`, `run` or `business`, an interval that isn't
`month` or `year`, or `year` for another plan than Pro), `409 plan_too_small`, `403
terms_required`, `403 account_disabled`, `403 billing_exempt`, `403 business_not_invited`, `409
business_invited`, `403 device_removed`.

### `POST /billing/portal`

Token. Stripe's customer portal for the account's customer, where the app's Manage, Fix payment,
Resubscribe and Update card buttons lead: the card (Run's runs are charged on its default), the
invoices, cancelling Pro at the period's end, and renewing a subscription set to end (Pro kept,
after a move to Run). Not a move between the plans: that is a checkout, above. It comes back
to `<downloadsUrl>/billing/done.html`. No other check: the terms let anyone cancel, before a new
version is accepted, with the account turned off, or made a tester (a customer can't lose the way
to end a subscription it pays). The owner's account, which can't check out, has no customer.

```json
{}
200 { "url": "https://billing.stripe.com/p/session/…" }
```

Errors: `409 no_billing_account`, `403 device_removed`.

### `GET /billing/switch`

Token, refused as `POST /billing/checkout` is. What the account's move between Pro monthly and Pro
yearly comes to if it is made now, for the app's Switch to yearly and Switch to monthly to say
before the customer confirms it in the portal (the checkout route opens that): Stripe's preview of
the move's invoice, made as the portal's settings make the move (at once, a new period from now,
the unused part of the period paid for credited). Nothing is changed or charged. In US cents:

```json
200 { "interval": "year", "priceCents": 69900, "unusedCents": 13481, "dueCents": 56419, "creditCents": 0,
      "renewsAt": "2027-10-28T02:07:35Z", "at": "2026-10-28T02:07:35Z" }
```

- `interval`: the one it moves to, the other than the subscription's. `priceCents`: the new
  price's charge for its first period, from the move (less any discount the subscription has).
  `unusedCents`: the credit for the unused part of the period paid for.
- `dueCents`: what is charged to the card at once, the charge less the credit and less any credit
  on the balance (a referral's); `creditCents`: what is left on the balance, where the credit is
  more than the charge (yearly to monthly, most of the year left: `{ "interval": "month",
  "priceCents": 19900, "unusedCents": 64155, "dueCents": 0, "creditCents": 44255 }`).
- `renewsAt`: when the new period ends and renews; `at`: the time it is for. The move made later
  credits a little less of the period paid for (under a cent a minute on Pro monthly), so the app
  asks again once a quote is a minute old, and as the pointer comes to the Switch.

Errors: `409 no_switch` (no Pro subscription on and renewing: none, Run, Business, one set to end or
moving to Run, or one with a payment to fix, which the portal's own page takes first), `409
business_invited`, `403 terms_required`, `403 account_disabled`, `403 billing_exempt`, `403
device_removed`.

### `GET /account/data`

Token. Everything the backend holds about the account, as a file its owner can read (the
Account card's **Download**, saved as JSON where they pick; `backend/src/lib/dataExport.ts`): the
user pool's sign-in (`signIn`: email, whether it is verified, when made and changed, its status,
its two-step sign-ins, and the sign-in devices Cognito remembers, each with its name, the address
it last signed in from and when), then every item the table holds about it, each kind under a name
that says what it is (`account`, `termsAccepted`, `trial`, `subscription`, `computers`, `session`,
`profileFingerprints`, `securitySignals`, `runs`, `runCovers`, `trialSignups`, `siteRequests`,
`referralCodeYouEntered`, `referralCredits`, `promoCodesRedeemed`, `changesToYourAccess`,
`trialComputers`, `problemsReported`, `pairedPhones`, `phonePairing`, `phoneConnections`,
`phoneRequestsCounted`, `relayTickets`, ...; one of a kind as the item, the rest as lists, `other` with its key for a
kind it doesn't name), each item's attributes as kept but the table's keys, its time to live as
`deletedAfter`; `problemsReportedInFull`, each problem it reported (signed in, or signed out from
one of its installations) whole from the reports bucket, up to 3 MB together, past which one is
said `omitted`; `backup`, where the account turned backup on, its versions kept (each one's size,
`bytes`, and `uploadedAt`, the newest `latest`), what they hold being sealed with the user's
passphrase; and `notIncluded`, what isn't in it and where that is (the profiles, on the computer
and, encrypted, in the backup; the payments, Stripe's; the request logs). Any signed-in account, whatever its state,
before the terms are accepted too; not a sign-in a reset ended, nor of a removed computer.

```json
200 { "about": "Everything OneProfile's servers hold…", "exportedAt": "2026-10-17T12:00:00Z", "userId": "…", "signIn": { "email": "sam@example.com", "rememberedDevices": [] }, "account": { "createdAt": "…" }, "computers": [ { "installationId": "…", "status": "ACTIVE" } ], "notIncluded": { "profiles": "…", "payments": "…", "requestLogs": "…" } }
```

Errors: `401 signed_out`, `401 account_deleted`, `403 device_removed`.

### `DELETE /account`

Token, from a sign-in that proved the password in the last 5 minutes (the access token's
`auth_time`, which a refresh keeps: the app signs in again for it, with the password typed on the
Account card). Deletes the account, whatever its state or plan; never the owner's. In this order,
so a deletion that stops part way finishes when asked again: its OneProfile Run runs whose money
is at stake settled (refunded where charged, as none will begin); in Stripe, each subscription of
its customer still on cancelled now (nothing prorated or refunded), then the customer deleted (its
cards and email; its payments and invoices stay, Stripe's), and a Business account's own price
archived; its `ACCOUNT` item made the mark of the account deleted (`deletedAt`, kept a day, which
refuses its access tokens still valid: `401 account_deleted`); every other item the table holds
about it deleted (each problem it reported, its whole in the reports bucket first), but each of its computers' trial claims (`TRIALCOMPUTER#`), kept with the account
taken off it, so a computer still has one trial, and its paired phones and tickets to the phone
relay with the rest; its backup, every version (`deleteBackup`, `backend/src/lib/backups.ts`); each
of its computers' and phones' connections to the relay told the account is gone and closed (the
`ended` frame, "The relay" below), so a phone app open on it says so at once; and its user deleted
from the user pool, which ends every sign-in of it. A friend's referral the account referred is refused when its payment comes
(`referrer_deleted`), and Stripe's last events of its subscription write nothing. Asked again
once deleted (its mark, with a token from before), what is left is seen to.

```json
200 { "deleted": true }
```

Errors: `403 recent_sign_in_required`, `403 owner_cannot_delete`, `401 signed_out`, `403 device_removed`.

### `POST /account/email`

Token. The account's email changed by its owner (the Account card's Change email,
`backend/src/lib/accountEmail.ts`), in three requests:

- `{"email": "<the new address>"}`, from a sign-in that proved the password in the last 5 minutes
  (the app signs in again for it, with the password typed on the card): the address checked as a
  new account's is (its shape and its domain's DNS) and refused where it is the account's already
  or another account's (by the user pool's email alias); then Cognito's `UpdateUserAttributes`,
  with the caller's own access token, sets it pending and emails a code there, to it alone. The
  account's email is as it was until the code is entered (the pool's `keepOriginal`), so a change
  given up needs nothing undone. Asked again, a new code is emailed, and the one before stops working
  (Cognito's `GetUserAttributeVerificationCode` would email the old address, so it isn't used).
- `{"code": "<the 6 digits>"}`: Cognito's `VerifyUserAttribute`, with the caller's token, makes the
  address the account's (refused `409 email_taken` where another account took it meanwhile), then
  the account's Stripe customer, if it has one, gets it as its email. The sign-in goes on: no
  token is revoked.
- `{}`: the Stripe customer's email set to the account's again, where a change answered `billing`
  `"pending"` (Stripe didn't answer then); the app asks at its next sign-in check.

```json
200 { "sentTo": "n***@e***" }
200 { "email": "new@example.com", "billing": "updated" | "none" | "pending" }
```

Errors: `403 recent_sign_in_required`, `400 email_syntax`, `400 email_no_domain`, `400 email_no_mail`,
`503 email_unchecked`, `409 email_taken`, `409 email_unchanged`, `400 code_mismatch`, `400
code_expired`, `429 too_many_attempts`, `502 code_not_sent`, `401 signed_out`, `401 account_deleted`,
`403 device_removed`.

### `POST /trial/signups`

Token, active device, session, the account checks. A sign-up (or simple sign-up) site is starting
on the free trial, and takes one of its 30 sign-ups first: the app asks before every real run of a
sign-up site (a single run, each of a YOLO run's sites, a spool job, a command-line run), and runs it
only once answered. The codes are `POST /runs`'s: of the profile, and of the profile and the site;
and `fingerprint`, the person's, as `POST /runs` has it: one the account didn't claim is `409
profile_not_claimed`, on any plan; a draft claim is one no more, as with `POST /runs`.

```json
{ "profile": "q5Yc0b5a4f7e3c1d4e2f9a", "site": "Jq3v9a8b7c6d5e4f3a2b0c", "fingerprint": "Jq3v…" }
200 { "signup": { "taken": true, "reason": "new_site" }, "trial": { "signups": 30, "signupsUsed": 4, "signupsLeft": 26 } }
200 { "signup": { "taken": false, "reason": "taken_before" }, "trial": { "signups": 30, "signupsUsed": 4, "signupsLeft": 26 } }
200 { "signup": { "taken": false, "reason": "not_trial" }, "trial": null }
```

- One a site, profile and person: a site taken before (a retry, a run again, the app asking twice)
  takes none, `taken_before`, even once the 30 are used; the profile edited into another person
  takes one of its own at each site. The 30 are the account's,
  counted on its `TRIAL`, never reset; and the trial is once a computer.
- The trial is for any number of profiles: each profile's sign-up at a site takes one of the 30.
- With the 30 taken, a new site is refused (`403 trial_signups_used`). The account is let in an
  hour more (`TRIAL_FINISH_MINUTES`) so the sign-ups running then (a YOLO run's other sites, the
  last one's emailed code) finish; then it is `EXPIRED` (`trial_ended`). The app shows the plan
  choice as soon as no site runs.
- Sign-ups taken at the same moment are counted one by one (the `TRIAL`'s count is the
  condition), never past 30.
- An account not on the trial (a plan, a tester's, the owner's): `not_trial`, nothing written.

Errors: `400 bad_request`, `403 trial_signups_used`, `409
profile_not_claimed`, the session, device and account checks (a trial over: `403 account_expired`,
`trial_ended`).

### `POST /runs`

Token, active device, session, the account checks. A run is starting: the app says it before each
YOLO start from the sidebar (a section's YOLO, an Everything run of every section's sites, said
once, their Continue, a pass over Needs you) and each site run by itself (from the list, or a spool runner's job), and on OneProfile Run the backend charges
it before the app may start it. A run is one YOLO pass over every section (prequalifications,
sign-ups, simple sign-ups and quotes) for one profile, or one site run by itself. Within 24 hours
of a charged pass's start, every YOLO start and every site run alone of the same profile is part
of it; within 24 hours of a charged site run alone, running that site again is.

```json
{ "runId": "0b5a4f7e-3c1d-4e2f-9a8b-7c6d5e4f3a2b", "kind": "yolo", "profile": "q5Yc0b5a4f7e3c1d4e2f9a", "fingerprint": "Jq3v…" }
{ "runId": "…", "kind": "site", "profile": "q5Yc0b5a4f7e3c1d4e2f9a", "site": "Jq3v9a8b7c6d5e4f3a2b0c", "fingerprint": "Jq3v…" }
200 { "run": { "id": "0b5a4f7e-…", "charged": true, "reason": "new_run", "amountCents": 5000, "listCents": 5000, "promotion": null, "creditCents": 0 }, "usage": { "runs": 3, "centsPerRun": 5000 } }
200 { "run": { "id": "…", "charged": true, "reason": "new_run", "amountCents": 3000, "listCents": 5000, "promotion": { "code": "SPRING20", "offCents": 1000 }, "creditCents": 1000 }, "usage": { "runs": 3, "centsPerRun": 5000 } }
200 { "run": { "id": "…", "charged": false, "reason": "retry" }, "usage": { "runs": 3, "centsPerRun": 5000 } }
200 { "run": { "id": "…", "charged": false, "reason": "not_charged" }, "usage": null }
402 { "error": "payment_declined", "code": "insufficient_funds", "declineMessage": "Your card has insufficient funds." }
402 { "error": "payment_needs_authentication", "url": "https://checkout.stripe.com/c/pay/cs_test_…", "expiresAt": "2026-10-14T13:00:00Z" }
```

- `runId`: a UUID the app makes for each start. The same id said again (the app trying again after
  a timeout, or after the customer confirmed its payment) is the same run: charged once, answered
  as the first time.
- `kind`: `yolo` (a YOLO start) or `site` (a site run by itself, which also needs `site`).
- `profile`, `site`: codes of 22 base64url characters, 16 bytes of HMAC-SHA256 of the profile, and
  of the profile and the site, with a key the app makes and keeps on the computer
  (`src/main/api/runService.ts`), which never leaves it. The backend can tell profiles and sites
  apart, but never which they are.
- `fingerprint`: the person the profile is, as `POST /profiles/claim` claimed it. A person the
  account didn't claim is `409 profile_not_claimed` on any plan (Pro, a trial, a tester's, the
  owner's, Run), and the run doesn't start: a profile edited into another person past the plan's
  people runs only once that person is claimed (or swapped in). A claim a save made (a draft) is
  one no more: the profile's removal no longer gives it back.
- On OneProfile Run (a card saved through Stripe): a start a charged run of the last 24 hours
  covers (a pass of the same profile as the same person; for a site alone, also that site's own
  charged run alone) is a `retry`, charged nothing. The person is their claim's (corrected or
  completed, still the same): a profile edited into another person is a new run, charged. Any other is a `new_run`, charged $50 for its one profile
  (`listCents`), less what the account's promo code takes off (`promotion`: its newest that still
  gives, `POST /promotions/redeem`) and then its referral credits (`creditCents`), never less than
  $0.50, Stripe's least (`amountCents`, what is charged). The run's record takes them as it is put,
  in the same transaction: a `once` code marked used by the run, the credits taken from the
  account's balance; a run refused, refunded or given up gives both back. Charged on the
  customer's default card (or its newest card) off-session: one PaymentIntent a run (made, its id
  recorded, then confirmed, by idempotency keys of the run's id), with the customer's email for the
  receipt. Only once it succeeded is the run answered `200` and what it covers kept for 24 hours;
  the app starts it only then. A card refused, none saved, or a bank asking to confirm the payment
  is `402` (above), and the run doesn't start: a refused run id is refused again (a new start is a
  new run, tried on the card as it is then); for a bank's confirmation, the off-session payment is
  cancelled and Stripe's page for the run (a Checkout session in payment mode, open an hour from
  the run's start, the card saved for the runs after and made the default) is the answer until it
  is paid, then the same run id is `200`. Should Stripe not answer, `500`, and the app says it
  again with the same id or doesn't start it.
- Any other account (Pro, a trial, whose sign-ups `POST /trial/signups` counts, the owner's, a
  running tester's, a test subscription the admin script set): `not_charged`, nothing written,
  nothing asked of Stripe.

Errors: `400 bad_request`, `402 payment_declined`, `402 payment_method_missing`, `402
payment_needs_authentication`, `409 profile_not_claimed`, `409 run_refunded`, `409 run_ended`, the
session, device and account checks.

### `POST /runs/{runId}/begin`

Token, active device, session, the account checks. The run's first site is starting: the app
waits on the answer before it loads the site. The charged run (the run itself, or for a retry, the
run it is part of) is `begun`: from now on it is never refunded, and it is counted in the month's
runs (`account.usage`). Said again, the same answer.

```json
{}
200 { "run": { "id": "0b5a4f7e-…", "begun": true } }
409 { "error": "run_refunded", "reason": "never_began" }
```

Errors: `404 run_not_found`, `409 run_refunded` (refunded first: the run must not go on), `409
run_not_paid`, the session, device and account checks.

### `POST /runs/{runId}/refund`

Token, active device, the account checks; not the session (a run that failed as another computer
took the session is refunded too). A charged run failed to start before its first site: refunded
in full at once, its cover gone, so starting it again is a new run. A run whose charge hadn't
finished has its payment (or its page for the bank's confirmation) closed, and is refunded if it
went through. `detail` is the app's words on why, kept with the run (one line, at most 200
characters). Said again, the same answer. A retry, or a run never charged, has nothing to refund.

```json
{ "reason": "start_failed", "detail": "The site panel couldn't open" }
200 { "run": { "id": "0b5a4f7e-…", "refunded": true, "reason": "start_failed" } }
200 { "run": { "id": "…", "refunded": false } }
```

A charged run whose first site never starts, and that the app doesn't say failed (it closed or
crashed first), is refunded by the backend's hourly sweep once its 24 hours are over (`reason`
`never_began`), unless a run started again under its cover began it; a charge that went through
after the request making it gave up is refunded then too (`charge_unfinished`).

Errors: `400 bad_request`, `404 run_not_found`, `409 run_begun`, the device and account checks.

### `POST /webhooks/stripe`

Open to the internet, as Stripe calls it, but every request must carry Stripe's
`Stripe-Signature` over its exact body (as API Gateway passes it, base64 or not), made with the
endpoint's signing secret (the stack's `PaymentWebhookSecret`) within 5 minutes of its time;
anything else is refused before anything is read. The only writer of an account's subscription,
but for the discount `GET /me` fills in on an item written before discounts were.

For each event it acts on, `checkout.session.completed`, `checkout.session.async_payment_succeeded`,
`customer.subscription.created`, `updated` and `deleted`, `customer.discount.created`, `updated`
and `deleted` (a subscription's discount), `invoice.created`, `invoice.paid` and
`invoice.payment_failed`, the subscription (or the Checkout session) is read again from Stripe's
API, so what is written is what Stripe says now, whatever the event said or the order the events
came in:

| Stripe's status | The `SUBSCRIPTION` item |
| --- | --- |
| `active`, `trialing` | `ACTIVE` until `currentPeriodEnd` (with `interval`, its price's: Pro monthly or yearly, a move between them in the portal written as it is made; and `discount` and `nextChargeCents`, below); `CANCELLED` with `currentPeriodEnd` its end when it is set to end then (`cancel_at_period_end`, `cancel_at`), `followedBy` `run` where a move to Run set it so (its metadata's `oneprofile_run_from` is that end) |
| `past_due` | `PAST_DUE`, `pastDueSince` the first failed payment's event (kept while it stays past due): access for 3 days from it |
| `canceled` | `CANCELLED`, `currentPeriodEnd` when it ended: no access from then; or, ended at the time a move to Run set, Run's item (`ACTIVE`, `plan` `run`) |
| `unpaid`, `paused` | `EXPIRED`: no access |
| `incomplete` | unchanged (its first payment is on its way): a trial goes on as it was |
| `incomplete_expired` | `EXPIRED` if it is the item's subscription, else unchanged |

An `ACTIVE` subscription's discount is its first discount's coupon (read with the subscription,
`discounts.source.coupon` expanded), as it comes to on the renewals from the next, as Stripe applies
it: a coupon used once, still on the subscription (Stripe takes it off as an invoice uses it),
until the renewal after the next; a repeating one until the first renewal from its end on (each
renewal before its end is discounted; one at its end, as a checkout's coupon's last month ends,
is charged in full); a forever one for good. Renewals are counted on the billing cycle's
anchor (its day of the month, or the month's last, and its time, in UTC). None is written where
none is left for the next renewal, for an amount in another currency than US dollars, or for a
price billing other than each month or each year. With one, the next renewal's charge is read from
Stripe's preview of its invoice (`nextChargeCents`); a preview that fails is logged (`next charge
not read`) and the subscription is written without it.

The account is the one the customer is linked to (GSI1), or for a customer linked to none, the
checkout's `client_reference_id` (or the subscription's metadata), linking it. An event already
seen (its id kept 30 days) answers `200` and changes nothing; one older than the item's
`lastEventAt` is only recorded; another subscription than the item's doesn't replace one still on.
The item and the event's id are written in one transaction, on condition that the item is still
the one read. Other events answer `200` and are ignored.

A completed Checkout session that saved a card for Run (setup mode, `POST /billing/checkout` with
`run`) makes the card the customer's default, which every run is charged on. With no subscription
of the customer's on, the account is on Run from then (its `SUBSCRIPTION` item Run's: `ACTIVE`, no
subscription id). With Pro on, Pro is set to end at its period's end, nothing prorated or refunded,
marked to be followed by Run (`oneprofile_run_from`), and its own `customer.subscription.updated`
writes it so; should Stripe fail to set it, the answer is `500` and Stripe's retry sets it. A Pro
renewed after such a move (in the portal) has the mark taken off, so a later cancelling ends it
with no Run after. A run's own payment page (payment mode, `POST /runs`) is `POST /runs`'s to
read: its events change nothing here. A Business subscription is written only for an account the
owner invited to Business, on a price made for that account (its metadata's `userId`); any other is
recorded, logged as an error, and written nowhere. One the owner ended at its period's end that the
account renews in the portal is set to end then again.

Referral credits: an invoice drafted (`invoice.created`: a renewal's, which Stripe finalizes an
hour on, waiting for this answer) of a Pro or Business subscription, read again from Stripe, is
given the account's referral credits, as many as its total: taken from the account's `CREDITS`
balance with a `CREDITUSE#<invoiceId>` item (once an invoice), and put on its Stripe customer's
balance (a balance transaction of the amount, negative, its metadata naming the invoice, made once
however many times it is asked), which the invoice takes as it is finalized. An invoice paid with
money (`invoice.paid`, `amount_paid` above 0) is a payment kept: an account that entered a friend's
referral code has its first payment marked and the friend credited (`POST /referrals/claim`). Both
happen before, and whatever, the rest of the event; a failure is `500`, so Stripe sends it again.
A tester's subscription (one it had as a customer) is written
as Stripe says too: its `TESTER` state wins over it while the grant runs, so no payment counts
against it, and after the grant the subscription stands as it truly is.

```json
200 { "received": true }
```

Errors: `400 signature_invalid`; `500` where Stripe's API couldn't be read, which Stripe retries.

### `POST /referrals/claim`

Token, the current terms accepted (`403 terms_required`), not disabled (`403 account_disabled`),
neither the owner's nor a running tester's (`403 billing_exempt`), and `X-Machine-Key` (`400
computer_unidentified`); like the billing routes, no registered device or session, as the app sends
it right after a sign-up. The account enters a friend's referral code (`GET /me`'s
`account.referral.code` of theirs), as a new account typed it at sign-up or from the Account card.
Once an account (`409 referral_exists`), and before it chooses a plan: an account with a
`SUBSCRIPTION` item (Pro or Business subscribed, or a card saved for Run) is `409
referral_too_late`. The code, as typed in any case with spaces or dashes, must be another account's
(`404 referral_code_unknown`; `409 referral_own_code`), and that account must never have been used
on this computer, nor this account on any of that one's (its computers, `GET /me`'s, and its trial's:
`409 referral_same_computer`), nor have entered this account's code (`409 referral_mutual`: one
referral between two accounts). Then a `REFERRED` item, `PENDING`, is put.

```json
{ "code": "K7Q2M9XD" }
200 { "referral": { "code": "K7Q2M9XD", "state": "PENDING" } }
```

The friend is credited $50 (`REFERRAL_CREDIT_CENTS`) once this account makes its first payment that
is kept: a Pro or Business invoice paid with money (the webhook's `invoice.paid`), or a OneProfile
Run run whose first site started (`POST /runs/{runId}/begin`; a run refunded, never begun, is no
payment). Its first payment is marked (`paidAt`, and an `OWEDREFERRALS` item), then the two
accounts are compared again: any computer in common, or any card in common (the fingerprints of
the cards each Stripe customer saved), and the referral is `REFUSED` (`same_computer`,
`same_payment_method`); otherwise `CREDITED`, the friend's `CREDITS` balance, credits earned and
referrals raised in the same transaction. Once a referral. Where crediting couldn't finish (Stripe
not answering), the hourly sweep finishes it.

Errors: `400 bad_request`, `400 computer_unidentified`, `403 terms_required`, `403
account_disabled`, `403 billing_exempt`, `403 device_removed`, `404 referral_code_unknown`, `409
referral_exists`, `409 referral_too_late`, `409 referral_own_code`, `409 referral_same_computer`, `409
referral_mutual`.

### `POST /promotions/redeem`

Token, active device, session, the account checks. A OneProfile Run account redeems one of the
owner's promo codes for its runs (`POST /admin/promotions`): each run's charge then takes it off
(`POST /runs`), a percent of $50 or an amount, never below $0.50. `once`: the next charged run, given
back where that run's money is (refused, refunded, given up); `repeating` (and a code Stripe has
as `forever`, a year): every run for its months from now (`until`). Pro's and Business's codes are
entered on Stripe's checkout page (`allow_promotion_codes`): any other account is `409
promotion_not_for_plan`.

The code (any case) is read from Stripe now: one that isn't the owner's (its metadata
`oneprofile_promotion`) is `404 promotion_not_found`; expired or ended `409 promotion_ended`;
redeemed its most times, Stripe's redemptions at checkouts and the runs' together, `409
promotion_used_up`, the code then ended in Stripe too, as it is once its last is redeemed here.
Once an account a code (`409 promotion_redeemed`), and one at a time: while one still takes
something off, `409 promotion_active` (with it). The account's `PROMOTION#<promotionCodeId>` item
and the code's count (`PROMO#<promotionCodeId>`, on condition it is below the room left) are written
in one transaction.

```json
{ "code": "spring20" }
200 { "promotion": { "code": "SPRING20", "percentOff": 20, "amountOffCents": null, "duration": "once", "months": null, "until": null } }
```

Errors: `400 bad_request`, `404 promotion_not_found`, `409 promotion_not_for_plan`, `409
promotion_active`, `409 promotion_redeemed`, `409 promotion_used_up`, `409 promotion_ended`, the
session, device and account checks.

### `POST /admin/promotions`

Token, active device, session, the account checks, owner. Makes a promo code in Stripe: a coupon
(its `name` the code; a `percentOff` of 1 to 100, or an `amountOffCents` in US dollars; `duration`
`once`, or `repeating` for `months`, 1 to 36), and its promotion code of `code` (3 to 20 letters,
digits and dashes, kept in capitals), which ends at `expiresAt` (a time ahead) and may be redeemed
`maxRedemptions` times (Stripe's own at checkouts, and the runs', together), if given; both marked
`oneprofile_promotion`. A code an active promotion code in Stripe has already, whoever's, is `409
promotion_code_taken`, and no coupon is made.

```json
{ "code": "FIRSTMONTH20", "percentOff": 20, "duration": "once" }
{ "code": "SPRING10", "amountOffCents": 1000, "duration": "repeating", "months": 3, "expiresAt": "2026-12-01T05:00:00Z", "maxRedemptions": 100 }
200 { "promotion": { "id": "promo_1Q…", "code": "FIRSTMONTH20", "percentOff": 20, "amountOffCents": null, "duration": "once", "months": null, "expiresAt": null, "maxRedemptions": null, "redemptions": 0, "runRedemptions": 0, "state": "ACTIVE", "createdAt": "2026-10-16T18:00:00Z" } }
```

Errors: `400 bad_request` (with what is wrong), `409 promotion_code_taken`, `403 owner_required`,
the device and account checks, `403 session_required`, `409 session_taken_over`.

### `GET /admin/promotions`

Token, active device, session, the account checks, owner. Every promo code the owner made, newest
first, as Stripe has it now (its most recent thousand), each with its `redemptions` (Stripe's at
checkouts and the runs', `runRedemptions`, together) and its `state`: `ACTIVE`, `EXPIRED` (past
`expiresAt`), `USED_UP` (redeemed its most times) or `ENDED`.

```json
200 { "promotions": [{ "id": "promo_1Q…", "code": "FIRSTMONTH20", "percentOff": 20, "amountOffCents": null, "duration": "once", "months": null, "expiresAt": null, "maxRedemptions": null, "redemptions": 14, "runRedemptions": 2, "state": "ACTIVE", "createdAt": "2026-10-16T18:00:00Z" }] }
```

Errors: `403 owner_required`, the device and account checks, `403 session_required`, `409
session_taken_over`.

### `POST /admin/promotions/{promotionId}/end`

Token, active device, session, the account checks, owner. Ends a promo code (Stripe's promotion
code, `active` false): no checkout takes it, and no Run account redeems it, from now. What it gave
stays: a subscription's discount runs its course, as a Run account's code does. Said again, the same
answer.

```json
200 { "promotion": { "id": "promo_1Q…", "code": "FIRSTMONTH20", "state": "ENDED", … } }
```

Errors: `404 promotion_not_found` (no code of the owner's), `403 owner_required`, the device and
account checks, `403 session_required`, `409 session_taken_over`.

### `GET /backup`

Token, installation, the account checks, an active device; not the session, so a computer that
doesn't hold it still syncs what it changed. The account's backup of its profiles now
(aws-architecture.md, "Backups, as built"), with a link that downloads it for 10 minutes, or null
where it has none; and the biggest backup taken. What is downloaded is sealed on the computer that
uploaded it, with a key only the user's backup passphrase makes: the backend can't open it.

```json
200 {
  "backup": { "versionId": "3HL4kqtJlcpXroDTDmJ…", "etag": "\"9b2cf535f27731c974343645a3985328\"", "size": 48213, "updatedAt": "2026-10-17T12:00:00Z", "latest": true, "url": "https://…s3.amazonaws.com/backups/8f1c…/profiles.bin?versionId=…&X-Amz-Signature=…", "expiresAt": "2026-10-17T12:10:00Z" },
  "maxBytes": 33554432
}
200 { "backup": null, "maxBytes": 33554432 }
```

The app asks as it opens, every 5 minutes while backup is on, and as its window is focused; it
downloads only a version whose `etag` isn't the one it last synced.

Errors: the account checks (`403 terms_required`, `account_disabled`, `account_expired`),
`403 device_unregistered`, `401`.

### `GET /backup/versions`

As `GET /backup` is checked. The versions of the account's backup kept, newest first (at most
200): the newest is the backup now; each earlier one is kept 30 days after a newer one replaced
it, and the 10 replaced last however old.

```json
200 { "versions": [{ "versionId": "…", "etag": "\"…\"", "size": 48213, "updatedAt": "2026-10-17T12:00:00Z", "latest": true }, …], "maxBytes": 33554432 }
```

### `GET /backup/versions/{versionId}`

As `GET /backup` is checked. One version of the account's backup, with a link that downloads it
for 10 minutes, as `GET /backup` answers it: what **Restore an earlier backup** opens.

Errors: `404 backup_version_not_found` (another account's version id is one too), as `GET /backup`'s.

### `POST /backup/upload`

As `GET /backup` is checked. A link to upload the account's backup, for 10 minutes, and the
headers to send with it, signed into it. The app then `PUT`s the bytes to `url` itself: they never
pass through the API.

```json
{ "size": 48213, "sha256": "<the bytes' SHA-256, base64>", "ifMatch": "\"9b2cf535f27731c974343645a3985328\"" }
200 { "upload": { "url": "https://…s3.amazonaws.com/backups/8f1c…/profiles.bin?X-Amz-SignedHeaders=content-length%3Bhost%3Bif-match%3Bx-amz-checksum-sha256&X-Amz-Signature=…", "method": "PUT", "headers": { "content-length": "48213", "x-amz-checksum-sha256": "<the same SHA-256>", "if-match": "\"9b2c…\"" }, "expiresAt": "2026-10-17T12:10:00Z" } }
```

`ifMatch` is the ETag of the version the upload replaces, the one the app last synced; `null` for
the account's first backup, which then sends `if-none-match: *` in its place. The link holds the
upload to `size` bytes, to the bytes whose SHA-256 is `sha256`, and to that condition, so S3
refuses the `PUT` with `412 Precondition Failed` where another computer's upload came first (the
app then downloads that one, merges it, and asks again), and with `403` for another size or
missing headers, and `400 BadDigest` for bytes the checksum doesn't match (it is a signed header, as S3
checks a checksum only there). S3 answers a successful `PUT` with the new version's `ETag` and
`x-amz-version-id`.

Errors: `400 bad_request` (`size` a whole number from 1, `sha256` base64 of 32 bytes, `ifMatch`
an S3 ETag or null), `413 backup_too_large` (with `maxBytes`), as `GET /backup`'s.

### `DELETE /backup`

Token. Deletes the account's backup, every version, for good. Any signed-in account may, whatever
its plan or state and from any of its computers, as it is the account's own data; only a sign-in
the account's password reset ended (`401 signed_out`) or whose computer was removed (`403
device_removed`) is refused. Each computer still syncing with it finds it gone at its next check
(`GET /backup` answers null), says so, and stops. The account's deletion does the same
(`deleteBackup`, `backend/src/lib/backups.ts`).

```json
200 { "deleted": 14 }
```

## The phone companion's routes

A phone signed in with the phone app (`src/phone/`, aws-architecture.md "The phone companion, as
built") pairs with one of the account's computers; then each tells the other, through the relay,
what the computer runs and what the phone asks. What they say is sealed end to end with the pair's
keys (`src/shared/phoneCrypto.ts`), which the backend never has: these routes keep only what routes
a message (which computer, which phone's sign-in, which connections are open), and pass each
message on without keeping it. The computer's routes (`/phone/pairing`, `/phone/pairs`,
`/phone/relay`) are checked as `GET /backup` is: token, installation, the account checks and an
active device, not the session. The phone app's (`/phone/app/...`) take the phone app's own client's
tokens alone (API Gateway's `PhoneJwt` authorizer: the desktop app's are refused there, and its
tokens are refused everywhere else), the account's sign-out marks (`401 signed_out`,
`account_deleted`) and the account checks; a phone takes no device and no session, and needs
neither, and isn't refused for its version. Its pair is the one bound to its sign-in's Cognito
device (the access token's `device_key`): `403 phone_device_required` for a token with none.

Rate limits, counted in a partition of the account's own (`PHONEUSE#`, apart from the one each
request reads, with a reference to each ticket given), answered `429 rate_limited` with `retryAt`,
the next window's start: 20 pairing offers an hour an account; 30 looks at the offer and answers an hour
from its phones; 120 tickets an hour a computer or a pair; 240 messages a minute each way of a pair.

### `POST /phone/pairing`

The computer's half of pairing a phone: a new pair id, its ECDH P-256 public key (65 bytes,
uncompressed, base64url) and its proof of the code it shows (an HMAC-SHA-256, base64url). Kept as
the account's one offer for 10 minutes, in place of any other.

```json
POST { "pairId": "kqbdtEEXi8UPmBJ6pk2uoA", "key": "BA…", "proof": "7V…" }
201 { "pairing": { "pairId": "kqbdtEEXi8UPmBJ6pk2uoA", "expiresAt": "2026-10-18T05:00:00Z" } }
```

Errors: `400 bad_request`, `409 phones_full` (the computer has its 5 phones paired, `max`),
`429 rate_limited`, as `GET /backup`'s.

### `GET /phone/pairing`

The computer's offer, which it asks every 2 seconds while it shows the code, and the phone's half
once the phone answered: its public key and proof, what kind of phone it is and its platform.

```json
200 { "pairing": { "pairId": "kqbd…", "expiresAt": "2026-10-18T05:00:00Z", "phone": null } }
200 { "pairing": { "pairId": "kqbd…", "expiresAt": "…", "phone": { "key": "BB…", "proof": "Qk…", "label": "iPhone", "platform": "ios", "answeredAt": "2026-10-18T04:51:02Z" } } }
```

Errors: `404 no_pairing` (none, expired, or another computer's offer since).

### `DELETE /phone/pairing`

Withdraws the computer's offer, where it is still this computer's: the user closed its code, or the
phone's proof didn't hold. `200 { "cancelled": true }` either way.

### `POST /phone/pairs`

Finishes the pairing, once the computer checked the phone's proof: one transaction deletes the
offer, puts the pair (`PAIR#<pairId>`: this computer, the phone's kind and platform, and its
sign-in's Cognito device) and deletes the pair the phone had before, as a phone pairs with one
computer at a time; that pair's computer and phone are told (`unpaired`, below).

```json
POST { "pairId": "kqbdtEEXi8UPmBJ6pk2uoA" }
201 { "pair": { "pairId": "kqbd…", "phone": { "label": "iPhone", "platform": "ios" }, "pairedAt": "2026-10-18T04:51:05Z", "online": false } }
```

Errors: `404 no_pairing` (the offer isn't this computer's answered one), `409 phones_full`.

### `GET /phone/pairs`

This computer's paired phones, oldest first, each with whether the phone app is connected now, and
how many a computer may have.

```json
200 { "pairs": [{ "pairId": "kqbd…", "phone": { "label": "iPhone", "platform": "ios" }, "pairedAt": "…", "online": true }], "max": 5 }
```

### `DELETE /phone/pairs/{pairId}`

Unpairs a phone from the computer: the pair deleted, the phone told down its connections, and
those connections closed. `200 { "removed": true }`. Errors: `404 not_paired`.

### `POST /phone/relay/ticket`

A ticket the computer connects to the relay with, for 60 seconds, once: the relay's address with it.
Only its SHA-256 is kept.

```json
201 { "relay": { "url": "wss://….execute-api.us-east-1.amazonaws.com/live?ticket=…", "expiresAt": "2026-10-18T04:52:01Z" } }
```

Errors: `409 no_phones` (nothing to listen for), `429 rate_limited`.

### `POST /phone/relay/send`

A message the computer sealed for one of its phones (`box`, base64url, 48 KB at most), sent on
down that phone's connections at once and kept nowhere. How many it reached: 0 where the phone app
isn't open.

```json
POST { "pairId": "kqbd…", "box": "AeR…" }
200 { "delivered": 1 }
```

Errors: `400 bad_request`, `404 not_paired`, `429 rate_limited`.

### `GET /phone/app/pairing`

The phone app's, as it pairs: the account's offer, which it checks the code typed on it against
(the computer's proof) before it answers.

```json
200 { "pairing": { "pairId": "kqbd…", "key": "BA…", "proof": "7V…", "computer": { "label": "SAMS-MAC", "platform": "darwin" }, "expiresAt": "…" } }
```

Errors: `404 no_pairing`, `409 pairing_answered` (another phone answered it first), `429 rate_limited`.

### `POST /phone/app/pairing`

The phone's half: its public key, its proof of the code over both keys, and what kind of phone it is
(a label of up to 40 characters, and `ios`, `android` or `other`). Kept once on the offer, with its
sign-in's Cognito device.

```json
POST { "pairId": "kqbd…", "key": "BB…", "proof": "Qk…", "label": "iPhone", "platform": "ios" }
202 { "answered": true }
```

Errors: `400 bad_request`, `404 no_pairing`, `409 pairing_answered` (or expired), `429 rate_limited`.

### `DELETE /phone/app/pair`

Unpairs from the phone: its pair deleted, its computer told, its own connections closed.
`200 { "removed": true }`. Errors: `404 not_paired`.

### `POST /phone/app/ticket`

The phone's pair (which computer, since when, and whether it is connected now) and a ticket to the
relay, as `POST /phone/relay/ticket`'s. The phone app asks as it opens and as it reconnects.

```json
201 { "pair": { "pairId": "kqbd…", "computer": { "label": "SAMS-MAC", "platform": "darwin" }, "pairedAt": "…", "online": true }, "relay": { "url": "wss://…?ticket=…", "expiresAt": "…" } }
```

Errors: `404 not_paired`, `429 rate_limited`.

### `POST /phone/app/send`

A message the phone sealed for its computer, as `POST /phone/relay/send`: `{ "box" }`, answered
`200 { "delivered": n }`. Errors: `400 bad_request`, `404 not_paired`, `429 rate_limited`.

### The relay

A WebSocket API (`RelayUrl`, its stage `live`), with no authorizer: `$connect` takes the `ticket`
in the address's query once (`401` and closed without one, and for a ticket whose account was
deleted, whose computer was removed, or whose phone's pair was undone since it was given), records
the connection, and tells the other side of each of its pairs. A side only listens: what it says goes by the routes above. The
backend posts these frames down a connection:

```json
{ "type": "box", "pairId": "kqbd…", "box": "AeR…" }
{ "type": "presence", "pairId": "kqbd…", "side": "phone", "online": true }
{ "type": "unpaired", "pairId": "kqbd…" }
{ "type": "ended", "reason": "account_deleted" }
```

`unpaired` is the pair undone from the other side, or replaced by the phone's next; `ended` is the
account deleted (`DELETE /account`), just before the backend closes the connection: the phone app
forgets its pair, its sign-in and its device, and says the account was deleted.

A connection idle for 10 minutes is closed: each side sends `{"action":"ping"}` every 4 minutes,
which a mock integration answers with nothing. API Gateway closes every connection after 2 hours;
the side connects again with a new ticket.

What a box holds (sealed: the backend never reads it) is `src/shared/phoneProtocol.ts`: the
computer's `state` (what it runs and its progress, what a run waits on, what it can start, the
profile's recent results and unanswered site questions, the scheduled run, and the pair's own
VAPID key), and its `done` and `plan` answers; the phone's `hello`, `plan`, `start`, `scheduleNow`,
`stop`, `answer` (a code, or questions' answers), `skip`, `question` and `push` (its push
subscription, or none). Each carries its own id and time: a side acts on a message once, and only
within 10 minutes of when it was sealed; the computer keeps the ids it took with the pair (sealed
on it), so one relayed again after the app restarts is refused too.

