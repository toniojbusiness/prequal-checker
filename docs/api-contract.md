# API contract

Every route of the backend's API, built and planned: what it takes, what it answers, who may call
it, and how it fails. The app's side of it is `src/main/api/contract.ts` (the shapes) and one
service a feature in `src/main/api/`; the backend's is one construct a feature in `infra/lib/` and
a handler a route in `backend/src/handlers/`. Why each exists is in
[aws-architecture.md](aws-architecture.md).

| Route | Auth | Phase | Construct | App service |
| --- | --- | --- | --- | --- |
| `GET /health` | open | 1, built | `api.ts` | `statusService.ts` |
| `GET /me` | token | 1, built (`userId`; `terms` in 3; `account` and `entitlements` in 4); grows to 6 | `account.ts` | `subscriptionService.ts`, `authService.ts` |
| `POST /terms` | token | 3, built | `account.ts` | `authService.ts` |
| `POST /devices/register` | token, installation | 5 | `devices.ts` | `deviceService.ts` |
| `GET /devices` | token | 5 | `devices.ts` | `deviceService.ts` |
| `DELETE /devices/{installationId}` | token | 5 | `devices.ts` | `deviceService.ts` |
| `POST /sessions/lease` | token, active device | 5 | `devices.ts` | `sessionService.ts` |
| `DELETE /sessions/lease` | token, installation | 5 | `devices.ts` | `sessionService.ts` |
| `GET /sites` | token, active device, session | 6 | `sites.ts` | `sitesService.ts` |
| `POST /profiles/claim` | token, active device | 6 | `sites.ts` | `profileService.ts` |
| `POST /billing/checkout`, `POST /billing/portal` | token | 8 | `payments.ts` | (Phase 8) |
| `POST /webhooks/stripe` | Stripe's signature | 8 | `payments.ts` | none: Stripe calls it |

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
  - *active device*: the installation is a registered, verified (`ACTIVE`) device of the account.
  - *session*: the installation holds the account's session lease.
- **Account checks**, on every route that does something (all but `/health`, `/me`, `/terms` and
  the webhook; `checkedAccount` in `backend/src/lib/accountCheck.ts` makes a route one): `403
  terms_required` until the current terms are accepted, `403 account_disabled`,
  `403 account_expired` with the `reason` (`GET /me`'s `account.access.reason`: a trial or paid
  period over, unpaid past the grace, no trial to be had), `403 review_required` (unusual use: the
  device must be verified again by an emailed code). Built (`accountRefusal`) but for
  `review_required`, which comes with Phase 6's unusual-use checks; they are the same decision as
  `GET /me`'s `account.access`, made at the server's time.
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
| 400 | `code_invalid` | A device code that doesn't match; `attemptsLeft` |
| 400 | `signature_invalid` | `POST /webhooks/stripe` without Stripe's valid signature |
| 401 | `access_token_required` | An ID token, or a token without a subject, in place of an access token |
| 403 | `terms_required` | The current terms aren't accepted; `current` |
| 403 | `account_disabled`, `account_expired`, `review_required` | The account's state, above; `account_expired` adds `reason` |
| 403 | `device_unregistered` | The installation isn't one of the account's devices |
| 403 | `device_pending` | Registered, but its emailed code isn't entered yet |
| 403 | `device_removed` | The device was removed from the account: its sign-in is over |
| 403 | `session_required` | The route needs the session, and this installation doesn't hold it |
| 404 | `device_not_found` | No such device on the account |
| 409 | `device_limit_reached` | The plan's devices are all in use; `maxDevices` |
| 409 | `swap_limit_reached` | No device removals left this month; `nextSwapAt` |
| 409 | `session_in_use` | Another installation holds the session; `heldBy` |
| 409 | `profile_limit_reached` | The plan's people are all claimed; `max` |
| 410 | `code_expired` | The device code is over 10 minutes old: register again for a new one |
| 410 | `session_lost` | The lease renewed had run out and another installation took the session |
| 429 | `code_attempts_exceeded` | 5 wrong codes: register again for a new one |
| 500 | `internal_error` | Anything else; the details are in the function's log, never in the answer |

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
  "session": { "state": "HELD", "leaseUntil": "2026-10-14T01:40:00Z" },
  "profiles": { "used": 1, "max": 2, "salt": "q5Yc…" }
}
```

Built: `userId`, `terms`, `account` and `entitlements`; `device`, `session` and `profiles` come with
Phases 5 and 6.

- `terms`: the current version, the one the account accepted (null for none), and where the
  documents are published, under the environment's downloads URL.
- `account.state`: one of `TRIAL`, `ACTIVE`, `PAST_DUE`, `CANCELLED`, `EXPIRED`, `DISABLED`. A new
  account with neither a trial nor a subscription is `EXPIRED`.
- `account.plan`: `starter` or `pro`, the subscription's, or else the trial's; null with neither.
- `account.access`: whether the account may use the app, and why; the same decision every later
  route makes (the account checks, above). `reason` is one of:

  | `allowed` | `reason` | When |
  | --- | --- | --- |
  | true | `trial` | A trial whose end is ahead |
  | true | `subscription_active` | Paid |
  | true | `past_due_grace` | A renewal's payment failed less than 3 days ago (`graceEndsAt`) |
  | true | `cancelled_until_period_end` | Cancelled, its paid period still running |
  | false | `terms_required` | The current terms aren't accepted (checked first) |
  | false | `account_disabled` | An administrator turned the account off |
  | false | `trial_ended` | The trial is over, and there is no subscription |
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
  overrides, if support granted any); null with no plan.
- `device.status` one of `UNREGISTERED`, `PENDING`, `ACTIVE`, `REMOVED`; `session.state` one of
  `HELD` (by this installation), `HELD_ELSEWHERE`, `NONE`. `profiles.salt` is the account's random
  salt for profile fingerprints (`POST /profiles/claim`).

**The trial starts here.** The account's first `GET /me` with the current terms accepted, no trial
or subscription yet, and not disabled, starts a 24-hour trial of Pro (the plan's `trialHours`) on
the server's clock: once an account, and once a computer, whichever account it is signed in to.
Without an `X-Machine-Key` no trial starts (`computer_unidentified`); from a computer that had one,
none does (`trial_used_on_this_computer`), and nothing is written, so the same account signed in on
a computer that never had a trial gets its own. A trial, once started, is never started again.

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

Token, installation. Registers the installation as a device of the account. A new installation
first gets an emailed code: the device is `PENDING` until the same call comes again with it.
Registering an `ACTIVE` device again only updates its `appVersion` and `lastSeenAt`.

```json
{ "platform": "darwin", "appVersion": "1.4.0", "label": "Sam's MacBook" }
202 { "device": { "installationId": "…", "status": "PENDING" }, "codeSentTo": "s•••@example.com" }

{ "platform": "darwin", "appVersion": "1.4.0", "code": "481503" }
200 { "device": { "installationId": "…", "status": "ACTIVE", "registeredAt": "…" } }
```

`platform` is Node's `process.platform`; `label` is the customer's name for it, optional. The code
is 6 digits, lasts 10 minutes and allows 5 attempts.

Errors: `409 device_limit_reached` (`maxDevices`), `400 code_invalid` (`attemptsLeft`), `410
code_expired`, `429 code_attempts_exceeded`, the account checks.

### `GET /devices`

Token. The account's devices, the asking one marked `current`, and what the plan allows.

```json
200 {
  "devices": [{ "installationId": "…", "status": "ACTIVE", "label": "Sam's MacBook", "platform": "darwin", "appVersion": "1.4.0", "registeredAt": "…", "lastSeenAt": "…", "current": true }],
  "limits": { "maxDevices": 2, "swapsPer30Days": 2, "swapsLeft": 1 }
}
```

### `DELETE /devices/{installationId}`

Token. Removes a device, within the plan's removals in 30 days. At once its session lease ends,
its every request is refused (`403 device_removed`) and Cognito forgets it (the device its refresh
token is bound to). Removing a removed device again answers as the first time, using no removal.

```json
200 { "device": { "installationId": "…", "status": "REMOVED", "removedAt": "…" }, "swapsLeft": 1 }
```

Errors: `404 device_not_found`, `409 swap_limit_reached` (`nextSwapAt`).

### `POST /sessions/lease`

Token, active device. The account's one session at a time. Without `sessionId` it takes the
session; with the lease's `sessionId` it renews it. The app renews every `renewEverySeconds`
while it runs; a lease not renewed runs out at `leaseUntil` (5 minutes), so a crashed app frees
the session by itself.

```json
{}
200 { "session": { "sessionId": "c3d1…", "leaseUntil": "2026-10-14T01:40:00Z", "renewEverySeconds": 120 } }

{ "sessionId": "c3d1…" }
200 { "session": { "sessionId": "c3d1…", "leaseUntil": "2026-10-14T01:42:00Z", "renewEverySeconds": 120 } }
```

Errors: `409 session_in_use` with `heldBy` (the app says "in use on another computer"):

```json
409 { "error": "session_in_use", "heldBy": { "label": "Sam's MacBook", "platform": "darwin", "since": "2026-10-14T00:55:00Z" } }
```

and `410 session_lost` (renewing a lease another installation took after it ran out),
`403 device_pending`, `403 device_removed`, `403 device_unregistered`, the account checks. Whether
a second computer may take the session over (after an emailed code, say) is a decision to make;
the request has room for a `takeOver` field.

### `DELETE /sessions/lease`

Token, installation. Gives the session up, as the app quits. `204`, also when this installation
didn't hold it.

### `GET /sites`

Token, active device, session. The current site catalog: where to download it, for a short while,
and its signature (ECDSA P-256 over SHA-256, by a KMS key), which the app checks against the
public key it ships with before loading any site from it. The app keeps the catalog it has when
`version` is unchanged.

```json
200 { "catalog": { "version": "2026-10-14.1", "sha256": "…", "size": 812345, "signature": "MEUCIQ…", "url": "https://…", "expiresAt": "2026-10-14T01:45:00Z" } }
```

Errors: `403 session_required`, the device and account checks.

### `POST /profiles/claim`

Token, active device. Claims a person against the plan's limit (Starter 1, Pro 2). `fingerprint`
is derived on the computer: scrypt of the profile's normalized identity (name, date of birth,
SSN) with `GET /me`'s `profiles.salt`, base64url. The backend keys it again with a secret of its
own before storing it. Claiming one already claimed answers `new: false` and uses nothing.

```json
{ "fingerprint": "Jq3v…" }
200 { "profile": { "new": true }, "profiles": { "used": 1, "max": 2 } }
```

Errors: `409 profile_limit_reached` (`max`), `400 bad_request`, the device and account checks.

### `POST /billing/checkout`, `POST /billing/portal` (Phase 8)

Token. A Stripe Checkout page to subscribe (`{ "plan": "pro" }`), or the Customer Portal to change
the card or plan or cancel: `200 { "url": "https://checkout.stripe.com/…" }`, opened in the
browser.

### `POST /webhooks/stripe` (Phase 8)

Open to the internet, as Stripe calls it, but every request must carry Stripe's
`Stripe-Signature` over its raw body, checked with the secret `PaymentWebhookSecret`. Events
already seen answer `200` and change nothing; events older than the subscription's last are
ignored. It handles `checkout.session.completed`, `customer.subscription.updated`,
`customer.subscription.deleted` and `invoice.payment_failed`.

```json
200 { "received": true }
```

Errors: `400 signature_invalid`.
