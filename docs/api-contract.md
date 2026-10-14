# API contract

Every route of the backend's API, built and planned: what it takes, what it answers, who may call
it, and how it fails. The app's side of it is `src/main/api/contract.ts` (the shapes) and one
service a feature in `src/main/api/`; the backend's is one construct a feature in `infra/lib/` and
a handler a route in `backend/src/handlers/`. Why each exists is in
[aws-architecture.md](aws-architecture.md).

| Route | Auth | Phase | Construct | App service |
| --- | --- | --- | --- | --- |
| `GET /health` | open | 1, built | `api.ts` | `statusService.ts` |
| `GET /me` | token | 1, built (`userId`; `terms` in 3; `account` and `entitlements` in 4; `device` and `profiles` in 5; `account.role` and `account.tester` with the owner and testers; `session` in 9) | `account.ts` | `subscriptionService.ts`, `authService.ts`, `profileService.ts` |
| `POST /terms` | token | 3, built | `account.ts` | `authService.ts` |
| `POST /devices/register` | token, installation | 5, built | `devices.ts` | `deviceService.ts` |
| `GET /devices` | token | 5, built | `devices.ts` | `deviceService.ts` |
| `DELETE /devices/{installationId}` | token | 5, built | `devices.ts` | `deviceService.ts` |
| `POST /sessions/lease` | token, active device | 5, built (step 9) | `devices.ts` | `sessionService.ts` |
| `DELETE /sessions/lease` | token, installation | 5, built (step 9) | `devices.ts` | `sessionService.ts` |
| `GET /sites` | token, active device, session | 6, built with 5 | `sites.ts` | `sitesService.ts` |
| `POST /profiles/claim` | token, active device, session | 6, built with 5 | `sites.ts` | `profileService.ts` |
| `POST /admin/testers` | token, active device, session, owner | built | `admin.ts` | `testerService.ts` |
| `GET /admin/testers` | token, active device, session, owner | built | `admin.ts` | `testerService.ts` |
| `DELETE /admin/testers/{userId}` | token, active device, session, owner | built | `admin.ts` | `testerService.ts` |
| `POST /billing/checkout` | token, the terms, not disabled, not never billed | 8, built | `payments.ts` | `upgradeService.ts` |
| `POST /billing/portal` | token | 8, built | `payments.ts` | `upgradeService.ts` |
| `POST /webhooks/stripe` | open, Stripe's signature | 8, built | `payments.ts` | none: Stripe calls it |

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
  - *active device*: the installation is a registered, verified (`ACTIVE`) device of the account,
    and the request's sign-in is the one its code was entered on: the access token's `device_key`,
    the Cognito device the app signed in as (every device is remembered, so every sign-in has one).
    The same installation id from another sign-in (another computer it was copied to, or this one
    signed in anew as a new Cognito device) is `device_pending` until it enters a code of its own,
    which then replaces the first. So one of the plan's devices is one computer. Every route but
    `/health`, `/me`, `/terms`, the device routes themselves and the webhook needs one (`checkedAccount`).
  - *session*: the installation holds the account's session lease (`POST /sessions/lease`). Every
    route that needs an active device needs it too, but the lease's own: refused `403
    session_required` (the app takes the session and asks again) or, where another computer took
    it over from this one, `409 session_taken_over`. The lease is the installation's, so the app, a
    spool runner and command-line runs on the computer share it.
  - *owner*: the access token's `cognito:groups` claim names `owners`, the user pool's group of the
    owner's account (aws-architecture.md, "The owner and testers"). Cognito signs it into the token
    and the authorizer checks the token, so the app can't claim it; only the administrator's script,
    with the operator's own AWS credentials, puts an account in the group, and no function may. A
    change to the group reaches a sign-in at its next token, within the hour. Any other account is
    refused `403 owner_required`, after the account, device and session checks.
- **Account checks**, on every route that does something (all but `/health`, `/me`, `/terms`, the
  billing routes, which have their own, and the webhook; `checkedAccount` in
  `backend/src/lib/accountCheck.ts` makes a route one): `403
  terms_required` until the current terms are accepted, `403 account_disabled`,
  `403 account_expired` with the `reason` (`GET /me`'s `account.access.reason`: a trial, paid
  period or tester grant over, unpaid past the grace, no trial to be had), `403 review_required` (unusual use: the
  device must be verified again by an emailed code). Built (`accountRefusal`) but for
  `review_required`, which comes with Phase 6's unusual-use checks; they are the same decision as
  `GET /me`'s `account.access`, made at the server's time. Before them all comes the device's: a
  sign-in whose device was removed is refused `403 device_removed` on every route, the device
  routes too. Then, on the routes that need an active device, `403 device_unregistered` or
  `403 device_pending`; and last, on the routes that need the session, `403 session_required` or
  `409 session_taken_over`.
- **Errors** answer `{ "error": "<code>", "message": "<words, optional>" }` with the codes below;
  some add fields, as listed. API Gateway's own answers keep its shape: `401
  {"message":"Unauthorized"}`, `404 {"message":"Not Found"}`, `429 {"message":"Too Many Requests"}`
  (the stage's throttle).
- **Changes only add.** A field, once answered, keeps its name and meaning; new fields can appear
  in any answer, and the app ignores those it doesn't know. A change that can't be made that way is
  a new route.

## Error codes

| Status | `error` | When |
| --- | --- | --- |
| 400 | `bad_request` | A body or parameter isn't what the route takes |
| 400 | `terms_version_unknown` | `POST /terms` names a version that isn't the current one; `current` |
| 400 | `code_invalid` | A device's or a takeover's code that doesn't match; `attemptsLeft` (0: the next try is refused) |
| 400 | `signature_invalid` | `POST /webhooks/stripe` without Stripe's valid signature |
| 400 | `tester_end_past` | `POST /admin/testers` with an `endsAt` that isn't ahead |
| 400 | `tester_email_invalid` | `POST /admin/testers` with an email the user pool won't take |
| 400 | `tester_is_owner` | `POST /admin/testers` with the owner's own email |
| 401 | `access_token_required` | An ID token, or a token without a subject, in place of an access token |
| 403 | `terms_required` | The current terms aren't accepted; `current` |
| 403 | `account_disabled`, `account_expired`, `review_required` | The account's state, above; `account_expired` adds `reason` |
| 403 | `device_unregistered` | The installation isn't one of the account's devices (or sent no `X-Installation-Id`) |
| 403 | `device_pending` | Registered, but its emailed code isn't entered yet; or an active device asked from another sign-in, which must enter a code of its own |
| 403 | `device_removed` | The device was removed from the account: this sign-in is over, and the app signs out |
| 403 | `email_unverified` | The account's email isn't verified, so no code can be sent to it |
| 403 | `session_required` | The route needs the session, and this installation doesn't hold it: take it (`POST /sessions/lease`) and ask again |
| 403 | `owner_required` | An owner route (`/admin/…`), from any account but the owner's |
| 403 | `billing_exempt` | `POST /billing/checkout` for an account that is never billed: the owner's, or a tester's while its grant runs (`neverBilled`, `backend/src/lib/accountState.ts`) |
| 404 | `device_not_found` | No such device on the account |
| 404 | `tester_not_found` | No tester of that user id |
| 409 | `device_limit_reached` | The plan's devices are all in use; `maxDevices` |
| 409 | `swap_limit_reached` | No device removals left this month; `nextSwapAt` |
| 409 | `session_in_use` | Another installation holds the session; `heldBy` (its `label`, `platform`, `since`, `lastSeenAt`) |
| 409 | `session_taken_over` | Another installation took the session over from this one, with a code emailed to the account; `takenBy` (its `label`, `platform`, and `at`, when) |
| 409 | `profile_limit_reached` | The plan's people are all claimed; `max` |
| 409 | `no_billing_account` | `POST /billing/portal` for an account that never subscribed: it has no Stripe customer |
| 410 | `code_expired` | The code is over 10 minutes old, or there is none: ask again for a new one |
| 410 | `session_lost` | The lease renewed had run out and another installation took the session; `heldBy` |
| 429 | `code_attempts_exceeded` | 5 wrong codes: ask again for a new one |
| 429 | `code_rate_limited` | Another code was asked for too soon: one a minute an installation, 10 a day an account, device and takeover codes together; `retryAt` |
| 500 | `internal_error` | Anything else; the details are in the function's log, never in the answer |
| 503 | `code_not_sent` | The device's or takeover's code couldn't be emailed, and is taken back: counted against no limit, so it may be asked for again at once; `reason` |
| 503 | `catalog_unavailable` | `GET /sites` before any site catalog is published to the environment |

## Routes

### `GET /health`

Open. The backend answers, and says which environment and version it is, so the app can tell it
reached the backend its build was made for.

```json
200 { "status": "ok", "environment": "dev", "version": "0.1.0" }
```

### `GET /me`

Token; `X-Installation-Id` and `X-Machine-Key` optional (without the installation, `device` and
`session` are left out; without the machine key, no trial can start). Who the caller is, and
everything the app shows about the account, as the backend works it out at this request, from the
account's items and its own clock (aws-architecture.md, "Account states"):

```json
200 {
  "userId": "8f1c…",
  "terms": { "current": "2026-10", "accepted": "2026-10", "documents": { "termsOfService": "https://d1….cloudfront.net/legal/terms-of-service.html", "privacyPolicy": "https://d1….cloudfront.net/legal/privacy-policy.html" } },
  "account": {
    "state": "TRIAL",
    "plan": "pro",
    "access": { "allowed": true, "reason": "trial" },
    "trial": { "plan": "pro", "startedAt": "2026-10-14T12:00:00Z", "endsAt": "2026-10-15T12:00:00Z", "remainingSeconds": 82800 },
    "subscription": null
  },
  "entitlements": { "maxDevices": 2, "maxProfiles": 2, "swapsPer30Days": 2, "trialHours": 24 },
  "device": { "status": "ACTIVE", "swapsLeft": 2 },
  "session": { "state": "HELD", "leaseUntil": "2026-10-14T12:05:00Z" },
  "profiles": { "used": 1, "max": 2, "salt": "q5Yc…" }
}
```

Built: `userId`, `terms`, `account`, `entitlements`, `device`, `session` and `profiles`.

- `terms`: the current version, the one the account accepted (null for none), and where the
  documents are published, under the environment's downloads URL.
- `account.state`: one of `TRIAL`, `ACTIVE`, `PAST_DUE`, `CANCELLED`, `EXPIRED`, `DISABLED`, `OWNER`
  (the owner's account), `TESTER` (a tester's, while its grant runs). A new account with neither a
  trial nor a subscription is `EXPIRED`.
- `account.plan`: `starter` or `pro`: Pro for a tester, else the subscription's, or else the
  trial's; null with neither, and for the owner's, which has no plan.
- `account.access`: whether the account may use the app, and why; the same decision every later
  route makes (the account checks, above). `reason` is one of:

  | `allowed` | `reason` | When |
  | --- | --- | --- |
  | true | `owner` | The owner's account: whatever its trial or subscription say, only disabled stops it |
  | true | `tester` | A tester's, its grant running: over its trial or subscription |
  | true | `trial` | A trial whose end is ahead |
  | true | `subscription_active` | Paid |
  | true | `past_due_grace` | A renewal's payment failed less than 3 days ago (`graceEndsAt`) |
  | true | `cancelled_until_period_end` | Cancelled, its paid period still running |
  | false | `terms_required` | The current terms aren't accepted (checked first) |
  | false | `account_disabled` | An administrator turned the account off |
  | false | `trial_ended` | The trial is over, and there is no subscription |
  | false | `tester_ended` | The tester's grant ended or was cancelled, and there is no subscription or running trial |
  | false | `trial_used_on_this_computer` | No trial: this computer (`X-Machine-Key`) had one, on another account |
  | false | `computer_unidentified` | No trial: no machine key was sent |
  | false | `no_trial_or_subscription` | Neither (a later route, which starts no trial) |
  | false | `payment_past_due` | Unpaid for 3 days or more |
  | false | `subscription_ended` | Cancelled and its period over, or ended |

- `account.trial`, when there is one: its plan (`pro`), start and end (the server's times), and
  the whole seconds left by the server's clock, never fewer than 0. Null otherwise.
- `account.subscription`, when there is one: its `status` (`ACTIVE`, `PAST_DUE`, `CANCELLED`,
  `EXPIRED`, as the payment provider's webhook writes it), `plan`, `currentPeriodEnd`,
  `cancelAtPeriodEnd`, and `graceEndsAt` (3 days from the first failed payment, for `PAST_DUE`;
  null otherwise). Null otherwise.
- `entitlements`: what the plan allows the account (the plan's limits with the account's own
  overrides, if support granted any); null with no plan. For the owner's account each is null: no
  limit at all.
- `account.role`: `owner`, `tester` (its grant running) or null; disabled, it is still said.
- `account.tester`, for an account the owner made a tester: `state` (`ACTIVE`, `ENDED` past its
  `endsAt`, `CANCELLED`), `grantedAt`, `endsAt` (null: until cancelled), `cancelledAt`. Null
  otherwise.
- `device`, with `X-Installation-Id`: how the installation stands for this sign-in ("active device"
  above), one of `UNREGISTERED` (not a device of the account, or one removed and signed in anew,
  which may register again), `PENDING` (waiting on its code), `ACTIVE`, `REMOVED` (this sign-in's
  device was removed: the app signs out); and `swapsLeft`, the plan's removals left in 30 days
  (null for the owner's: no limit).
- `profiles`, once the current terms are accepted: the people claimed (`used`), the plan's (`max`, null for the owner's),
  and the account's random `salt` for profile fingerprints (`POST /profiles/claim`), made the first
  time it is asked for and the same from then on.
- `session`, with `X-Installation-Id`: the account's session as this installation stands with it.
  `state` is one of `HELD` (by this installation, until `leaseUntil`), `HELD_ELSEWHERE` (by
  another, `heldBy` as `session_in_use` has it, and `takenOver: true` where it took it over from
  this one), `NONE` (no lease running).

**The trial starts here.** The account's first `GET /me` with the current terms accepted, no trial
or subscription yet, not disabled, and neither the owner's nor ever a tester's (whose grant is its
access, and once ended, over), starts a 24-hour trial of Pro (the plan's `trialHours`) on
the server's clock: once an account, and once a computer, whichever account it is signed in to.
Without an `X-Machine-Key` no trial starts (`computer_unidentified`); from a computer that had one,
none does (`trial_used_on_this_computer`), and nothing is written, so the same account signed in on
a computer that never had a trial gets its own. A trial, once started, is never started again.

For the owner's account:

```json
200 {
  "userId": "…",
  "account": { "state": "OWNER", "plan": null, "access": { "allowed": true, "reason": "owner" }, "trial": null, "subscription": null, "role": "owner", "tester": null },
  "entitlements": { "maxDevices": null, "maxProfiles": null, "swapsPer30Days": null, "trialHours": null },
  "device": { "status": "ACTIVE", "swapsLeft": null },
  "profiles": { "used": 3, "max": null, "salt": "…" }
}
```

and a tester's, until the end of Nov 30 in the owner's time zone:

```json
"account": { "state": "TESTER", "plan": "pro", "access": { "allowed": true, "reason": "tester" }, "role": "tester", "tester": { "state": "ACTIVE", "grantedAt": "2026-10-14T17:00:00Z", "endsAt": "2026-12-01T05:00:00Z", "cancelledAt": null }, … }
```

Errors: `401`.

### `POST /terms`

Token. Accepts the terms of service and privacy policy: at sign-up (the required checkbox, sent
at the account's first sign-in), and again when `GET /me` shows a newer `terms.current`. The
backend records the version and its own time on the account, making the account the first time,
and a `TERMS#<version>` item kept as the record, with the installation (`X-Installation-Id`) and
a hash of the source network (its /24 or /48). Accepting a version again changes nothing and
answers as the first time, with the first `acceptedAt`. The version is `config/terms.json`'s.

```json
{ "version": "2026-10" }
200 { "terms": { "current": "2026-10", "accepted": "2026-10", "acceptedAt": "2026-10-14T01:30:00Z" } }
```

Errors: `400 terms_version_unknown` (with `current`), `400 bad_request`.

### `POST /devices/register`

Token, installation, the account checks. Registers the installation as a device of the account,
within the plan's devices (`maxDevices`: Starter 1, Pro 2; no limit for the owner's account, whose
every new computer still waits on its emailed code). A new installation is `PENDING`, which
takes one of them, and the account is emailed a code (Amazon SES, to its verified email in Cognito,
never an address the app sends); the same call with `code` makes it `ACTIVE`. Registering an
`ACTIVE` device again only updates its `platform`, `appVersion`, `label` and `lastSeenAt`.

```json
{ "platform": "darwin", "appVersion": "1.4.0", "label": "Sam's MacBook" }
202 { "device": { "installationId": "…", "status": "PENDING" }, "codeSentTo": "s•••@example.com", "codeExpiresAt": "2026-10-14T12:10:00Z" }

{ "platform": "darwin", "appVersion": "1.4.0", "code": "481503" }
200 { "device": { "installationId": "…", "status": "ACTIVE", "registeredAt": "…", "verifiedAt": "…", "lastSeenAt": "…", "label": "Sam's MacBook", "platform": "darwin", "appVersion": "1.4.0" } }
```

- `platform` is Node's `process.platform` (`[a-z0-9]{1,16}`), `appVersion` the app's (`[0-9A-Za-z.+-]{1,32}`);
  `label` is the computer's name, optional, kept to 64 characters without control characters.
- The code is 6 digits, lasts 10 minutes and allows 5 wrong tries; only the backend's HMAC of it,
  with a secret of its own, is kept. It is emailed from the environment's sending identity
  (`deviceCodes`, `infra/lib/environments.ts`), plain text, naming the platform alone.
- Without `code`, a pending device whose code is still open answers 202 again and sends none (the
  app registers each time it starts); `"resend": true` sends another. A code is sent at most once a
  minute an installation and 10 times a day an account (`429 code_rate_limited`, `retryAt`).
- A code SES refuses to send is `503 code_not_sent`, with why in `reason`: `address_unverified`
  (SES's sandbox, which mails only addresses verified in it: an environment before production
  access, dev), `busy` (SES's sending rate or daily quota), or `unavailable` (anything else; new
  reasons may come, and the app shows them as this one). The code is taken back (its `VERIFY#` item,
  and the account's `recentCodes` as they were), so it counts against neither limit and the device
  has none to wait on: asking again (`"resend": true`) sends one at once. A new device stays
  `PENDING`, holding its place among the plan's.
- The device is bound to the sign-in its code was entered on (the access token's `device_key`).
  From another sign-in, an `ACTIVE` device answers 202 too and is sent a code (it takes no other of
  the plan's devices); entering it binds the device to the new sign-in, and Cognito forgets the old
  one's device, so only one computer uses it. A token without a `device_key` is `400 bad_request`.
- A removed installation signed in anew (another Cognito device) registers again, as a new one;
  from the sign-in that was removed, `403 device_removed`.
- The limit is the registration's own condition (one `TransactWriteItems`, aws-architecture.md,
  access pattern 3): two installations registering at once can't both pass it.

Errors: `409 device_limit_reached` (`maxDevices`), `400 code_invalid` (`attemptsLeft`), `410
code_expired` (no open code), `429 code_attempts_exceeded`, `429 code_rate_limited` (`retryAt`),
`503 code_not_sent`, `403 email_unverified`, `403 device_removed`, `400 bad_request`, the account checks.

### `GET /devices`

Token, the account checks. The account's devices in use or waiting on their code (removed ones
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
a `PENDING` one's, which never was in use, isn't. At once its every request is refused (`403
device_removed`, its lease's renewals too), a session it held is freed for another computer, and
Cognito forgets its device (`AdminForgetDevice`), so its refresh token is refused: the app there is
signed out at its next request. It may come back only by signing in again and entering a new code, within the plan's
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

**Taking it over** (the captain's decision: a second computer may, after an emailed code).
`{ "takeOver": true }` emails a code to the account's verified email in Cognito, as a new device's
is (`POST /devices/register`): 6 digits, kept only as the backend's HMAC (for this purpose alone,
so a device code can't stand in for it), 10 minutes, 5 wrong tries, at most once a minute an
installation and 10 a day an account with the device codes, from the environment's sending
identity, naming the asking platform alone. Asked again while one is open, it sends none
(`"resend": true` sends another). With `code`, the session moves to this installation at once (one
transaction: the lease put on condition that it is still the holding the code was asked against,
and the code taken). When no lease is running, either just takes it, with no code.

```json
{ "takeOver": true }
202 { "takeOver": { "codeSentTo": "s•••@example.com", "codeExpiresAt": "2026-10-14T12:10:00Z" }, "heldBy": { "label": "Sam's MacBook", "platform": "darwin", "since": "…", "lastSeenAt": "…" } }

{ "takeOver": true, "code": "481503" }
200 { "session": { "sessionId": "9a1b…", "leaseUntil": "2026-10-14T12:06:00Z", "renewEverySeconds": 120 } }
```

The installation it was taken from is told at its next renewal, or its next request on any route
that needs the session, until that lease ends: `409 session_taken_over`, with who took it and
when. The app there ends its runs after the step they are on, and shows why:

```json
409 { "error": "session_taken_over", "takenBy": { "label": "SAMS-WORK-PC", "platform": "win32", "at": "2026-10-14T12:01:00Z" } }
```

Errors: `409 session_in_use` (`heldBy`), `410 session_lost` (`heldBy`), `409 session_taken_over`
(`takenBy`), `400 code_invalid` (`attemptsLeft`), `410 code_expired`, `429 code_attempts_exceeded`,
`429 code_rate_limited` (`retryAt`), `503 code_not_sent`, `403 email_unverified`, `400
bad_request`, `403 device_pending`, `403 device_removed`, `403 device_unregistered`, the account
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

Token, active device, session, the account checks. Claims a person against the plan's limit (Starter 1,
Pro 2; none for the owner's account, which answers `max: null`). `fingerprint` is derived on the computer (`src/main/api/profileService.ts`): scrypt (N
2^15, r 8, p 1, 32 bytes) of the profile's normalized identity (first and last name, letters only
in lower case without accents; date of birth; SSN's digits) with `GET /me`'s `profiles.salt`,
base64url (43 characters). The backend keys it again with the fingerprint secret (HMAC-SHA256)
before storing it as `PROFILE#<key>`, so the same person on another account (another salt) is an
unrelated key. Claiming one already claimed answers `new: false` and uses nothing. The app claims
a profile as a run from the sidebar starts, and shows the answer; enforcing it in runs comes later.

```json
{ "fingerprint": "Jq3v…" }
200 { "profile": { "new": true }, "profiles": { "used": 1, "max": 2 } }
```

Errors: `409 profile_limit_reached` (`max`), `400 bad_request`, the session, device and account checks.

### `POST /admin/testers`

Token, active device, the account checks, owner. Makes the account of `email` a tester: free
Pro-level access (Pro's entitlements), never billed, until `endsAt` (an ISO 8601 time ahead, in
UTC), or with none until cancelled. An email with no account gets one (Cognito's `AdminCreateUser`,
its email verified), and Cognito emails it an invite with a temporary password, which the app's
sign-in asks to change (`NEW_PASSWORD_REQUIRED`); an account invited before that never signed in is
invited again (`invited: true`, a new temporary password); an account already in use is made a
tester as it is, with no email (`invited: false`). The tester accepts the terms like anyone, and
gets no trial. The grant and its record (who, what, when: an `AUDIT` item) are written together.
Granting a tester again replaces its grant: a new end, or one cancelled given back. The email is
trimmed and taken in lower case, as sign-in is.

```json
{ "email": "tess@example.com", "endsAt": "2026-12-01T05:00:00Z" }
200 { "tester": { "userId": "7e57…", "email": "tess@example.com", "state": "ACTIVE", "signedIn": false, "grantedAt": "2026-10-14T17:00:00Z", "endsAt": "2026-12-01T05:00:00Z", "cancelledAt": null }, "invited": true, "addressApproval": "sent" }
```

Where the environment's SES is in its sandbox (dev, until production access), no device code
reaches an address that isn't verified in SES, so the invite also starts the tester's address's
verification there, and says how it went in `addressApproval`: `sent` (SES emailed the address a
link to open, again for one not yet opened), `verified` (it is already), or `failed` (SES couldn't
be asked: inviting again asks again). The grant stands whichever. Out of the sandbox, or once SES
has production access, nothing is asked and `addressApproval` is left out.

Errors: `403 owner_required`, `400 tester_end_past`, `400 tester_email_invalid`, `400
tester_is_owner`, `400 bad_request`, the device and account checks.

### `GET /admin/testers`

Token, active device, the account checks, owner. Every tester the owner made, newest grant first,
running, ended or cancelled, each with its email from the user pool (null for an account no longer
there; the table keeps none) and whether it has signed in yet (`signedIn: false`: its invite's
temporary password still unused). Listed from an index, which can lag a write by a moment: the app
keeps the row a `POST` or `DELETE` answered over the listed one.

```json
200 { "testers": [{ "userId": "7e57…", "email": "tess@example.com", "state": "ACTIVE", "signedIn": true, "grantedAt": "…", "endsAt": null, "cancelledAt": null }] }
```

Errors: `403 owner_required`, the device and account checks.

### `DELETE /admin/testers/{userId}`

Token, active device, the account checks, owner. Cancels a tester's grant, and records it. Its
access ends at its next request (`403 account_expired`, `tester_ended`); the account stays, signed
in, so the app can say why. Cancelling one cancelled before answers as the first time, recording
nothing.

```json
200 { "tester": { "userId": "7e57…", "email": "tess@example.com", "state": "CANCELLED", "signedIn": true, "grantedAt": "…", "endsAt": null, "cancelledAt": "2026-10-14T18:00:00Z" } }
```

Errors: `404 tester_not_found`, `403 owner_required`, the device and account checks.

### `POST /billing/checkout`

Token; the current terms accepted (`403 terms_required`), not turned off (`403
account_disabled`), and not an account that is never billed, the owner's or a running tester's
(`403 billing_exempt`). Not the other account checks: an account whose trial or subscription is over
may subscribe, from any of its computers. Where the app's Subscribe and Upgrade buttons lead,
opened in the browser.

```json
{ "plan": "pro" }
200 { "url": "https://checkout.stripe.com/c/pay/cs_test_…", "opens": "checkout" }
200 { "url": "https://billing.stripe.com/p/session/…", "opens": "portal" }
```

- With no subscription of the account's on in Stripe (asked of Stripe, not the table), a Stripe
  Checkout page subscribing to the plan's monthly price, found by its lookup key
  (`oneprofile-starter-monthly`, `oneprofile-pro-monthly`). For the account's own Stripe customer,
  made at its first checkout with its verified email (for receipts) and its user id, and linked to
  the account (`providerCustomerId`, found by GSI1); the account's user id as its
  `client_reference_id`. Any of the customer's checkouts still open are closed first, so only one
  can be paid.
- With one on (active, past due or unpaid), never a second: the customer portal, straight to
  confirming the move to `plan` where it can be made (an active subscription moving up, or down to
  Starter when the account's computers and people fit Starter's), else its home page.
- Checkout comes back to `<downloadsUrl>/billing/success.html` or `cancel.html`: pages saying to
  return to the app. Nothing here changes what the account may do: only the webhook does.

Errors: `400 bad_request` (a plan that isn't `starter` or `pro`), `403 terms_required`, `403
account_disabled`, `403 billing_exempt`, `403 device_removed`.

### `POST /billing/portal`

Token. Stripe's customer portal for the account's customer, where the app's Manage, Fix payment and
Resubscribe buttons lead: the card, the invoices, a move between the plans (none down to Starter
while the account has more computers or people than Starter allows, as the terms say), cancelling
at the period's end, and renewing a subscription set to end. It comes back to
`<downloadsUrl>/billing/done.html`. No other check: the terms let anyone cancel, before a new
version is accepted, with the account turned off, or made a tester (a customer can't lose the way
to end a subscription it pays). The owner's account, which can't check out, has no customer.

```json
{}
200 { "url": "https://billing.stripe.com/p/session/…" }
```

Errors: `409 no_billing_account`, `403 device_removed`.

### `POST /webhooks/stripe`

Open to the internet, as Stripe calls it, but every request must carry Stripe's
`Stripe-Signature` over its exact body (as API Gateway passes it, base64 or not), made with the
endpoint's signing secret (the stack's `PaymentWebhookSecret`) within 5 minutes of its time;
anything else is refused before anything is read. The only writer of an account's subscription.

For each event it acts on, `checkout.session.completed`, `checkout.session.async_payment_succeeded`,
`customer.subscription.created`, `updated` and `deleted`, `invoice.paid` and
`invoice.payment_failed`, the subscription is read again from Stripe's API, so what is written is
what Stripe says now, whatever the event said or the order the events came in:

| Stripe's status | The `SUBSCRIPTION` item |
| --- | --- |
| `active`, `trialing` | `ACTIVE` until `currentPeriodEnd`; `CANCELLED` with `currentPeriodEnd` its end when it is set to end then (`cancel_at_period_end`, `cancel_at`) |
| `past_due` | `PAST_DUE`, `pastDueSince` the first failed payment's event (kept while it stays past due): access for 3 days from it |
| `canceled` | `CANCELLED`, `currentPeriodEnd` when it ended: no access from then |
| `unpaid`, `paused` | `EXPIRED`: no access |
| `incomplete` | unchanged (its first payment is on its way): a trial runs on |
| `incomplete_expired` | `EXPIRED` if it is the item's subscription, else unchanged |

The account is the one the customer is linked to (GSI1), or for a customer linked to none, the
checkout's `client_reference_id` (or the subscription's metadata), linking it. An event already
seen (its id kept 30 days) answers `200` and changes nothing; one older than the item's
`lastEventAt` is only recorded; another subscription than the item's doesn't replace one still on.
The item and the event's id are written in one transaction, on condition that the item is still
the one read. Other events answer `200` and are ignored. A tester's subscription (one it had as a
customer) is written as Stripe says too: its `TESTER` state wins over it while the grant runs, so
no payment counts against it, and after the grant the subscription stands as it truly is.

```json
200 { "received": true }
```

Errors: `400 signature_invalid`; `500` where Stripe's API couldn't be read, which Stripe retries.
