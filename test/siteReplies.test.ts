// What a site's replies to its own requests say, from made-up replies.
import assert from "node:assert/strict";
import { test } from "node:test";
import { EventEmitter } from "node:events";
import { blockedNavigation, describeReplies, pageAddress, replyAddress, replyKeys, replyMade, replySaid, watchReplies } from "../src/main/siteReplies";

/** [what, body, status, what it says] */
const SAID: Array<[string, string, number, string]> = [
  ["a JSON error's message", JSON.stringify({ message: "Invalid phone number" }), 400, "Invalid phone number"],
  ["GraphQL errors, the data left out", JSON.stringify({ data: { createAccount: null }, errors: [{ message: "Email is already registered", path: ["createAccount"] }] }), 200, "Email is already registered"],
  ["success: false with a reason", JSON.stringify({ success: false, reason: "reCAPTCHA verification failed" }), 200, "reCAPTCHA verification failed"],
  ["a status of error", JSON.stringify({ status: "error", errorMessage: "Error saving changes." }), 200, "Error saving changes."],
  ["nested field errors", JSON.stringify({ fieldErrors: { errors: [{ field: "zip", code: "INVALID_ZIP", description: "Enter a valid ZIP code" }] } }), 422, "INVALID_ZIP; Enter a valid ZIP code"],
  ["a reply with no failure", JSON.stringify({ success: true, message: "Account created", customerId: "123" }), 200, ""],
  ["an empty errors list", JSON.stringify({ errors: [], token: "abc" }), 200, ""],
  ["an error page's title", "<html><head><title>403 Forbidden</title></head><body>...</body></html>", 403, "403 Forbidden"],
  ["a short plain-text error", "Too many requests, try again later", 429, "Too many requests, try again later"],
  ["a token-like plain body", "eyJhbGciOiJIUzI1NiJ9.e30.abc", 401, ""],
  ["a plain body that succeeded", "OK", 200, ""],
  ["a form's errors by field (World Market, on SFCC)", JSON.stringify({ action: "Account-SubmitRegistration", fields: { dwfrm_profile_customer_phone: "This phone number is already in use." }, aFieldErrors: [] }), 200, "This phone number is already in use."],
  ["a client error message (EPIC Theatres)", JSON.stringify({ peachCode: 1, statusCode: 400, clientErrorMessage: "Email already registered" }), 200, "Email already registered"],
  ["errorCode 0, SAP Customer Data Cloud's no error (Jeep)", JSON.stringify({ callId: "c", errorCode: 0, statusCode: 200, statusReason: "OK" }), 200, ""],
  ["a nonzero errorCode with its message (SAP Customer Data Cloud)", JSON.stringify({ errorCode: 400009, errorMessage: "Validation error", statusCode: 400 }), 200, "400009; Validation error"],
  ["a form's fields echoed back, no error among them", JSON.stringify({ success: true, fields: { dwfrm_profile_customer_firstname: "Zelinda" } }), 200, ""],
];

for (const [what, body, status, said] of SAID) {
  test(`reply: ${what}`, () => assert.equal(replySaid(body, status), said));
}

test("reply address: host and path, no query, long tokens and emails taken out", () => {
  assert.equal(replyAddress("https://www.example.com/api/v1/register?email=a%40b.com&t=1"), "www.example.com/api/v1/register");
  assert.equal(replyAddress("https://id.example.com/session/3f2a9c0e-1b2d-4c5e-8f9a-0b1c2d3e4f5a/verify"), "id.example.com/session/<x>/verify");
  assert.equal(replyAddress("https://www.example.com/users/someone@example.com/exists"), "www.example.com/users/<email>/exists");
});

test("replies: the failed ones, else everything sent, at most four", () => {
  const r = (url: string, status: number, said = "") => ({ at: 0, method: "POST", url, status, said });
  assert.equal(describeReplies([r("a.test/log", 200), r("a.test/register", 400, "Invalid phone")]), `POST a.test/register 400 "Invalid phone"`);
  assert.equal(describeReplies([r("a.test/register", 200)]), "POST a.test/register 200");
  assert.equal(describeReplies([]), "");
  assert.equal(describeReplies([1, 2, 3, 4, 5].map((n) => r(`a.test/${n}`, 200))).split("; ").length, 4);
});

test("replies: one sent again with the same reply is told once, with how many times, so it leaves room for the rest", () => {
  const r = (url: string, status = 201) => ({ at: 0, method: "POST", url, status, said: "", keys: ["success"] });
  const sensor = "www.example.com/Uw2WWX/jM85/m1/7dJr";
  assert.equal(
    describeReplies([r(sensor), r("www.example.com/api/transact/signup/", 200), r(sensor), { ...r("www.example.com/api/transact/shopperContext/", 200), method: "PUT" }, r(sensor), r("www.example.com/api/transact/token/", 200)]),
    `POST ${sensor} 201 {success} x3; POST www.example.com/api/transact/signup/ 200 {success}; PUT www.example.com/api/transact/shopperContext/ 200 {success}; POST www.example.com/api/transact/token/ 200 {success}`,
  );
});

test("reply keys: a JSON object's field names, two levels down, never its values", () => {
  assert.deepEqual(replyKeys(JSON.stringify({ result: { valid: true, email: "a@b.com" }, redirect: "/x" })), ["result{valid,email}", "redirect"]);
  assert.deepEqual(replyKeys("[1,2]"), []);
  assert.deepEqual(replyKeys("<html>"), []);
  const r = { at: 0, method: "POST", url: "a.test/signup", status: 200, said: "", keys: ["result{valid}"] };
  assert.equal(describeReplies([r]), "POST a.test/signup 200 {result{valid}}");
});

test("page address: plain-word query values kept, a member number, a name or a token taken out", () => {
  assert.equal(pageAddress("https://www.example.com/web/welcome?firstName=Zelinda%20%20&memberNumber=R9X2K41&registration=true#top"), "https://www.example.com/web/welcome?firstName=<x>&memberNumber=<x>&registration=true");
  assert.equal(pageAddress("https://www.example.com/account/?messageType=NewAccount"), "https://www.example.com/account/?messageType=NewAccount");
  assert.equal(pageAddress("https://www.example.com/a/z@example.com/b"), "https://www.example.com/a/<email>/b");
  assert.equal(pageAddress("not a url"), "");
});

test("a refused navigation is logged without what its address carries: an emailed link's token, an email, a file's path", () => {
  const line = blockedNavigation("https://accounts.example.com/verify/9f3c2a7b1e4d4c8a9b0e?email=sam%40example.com&code=482913&utm_source=email#done");
  assert.equal(line, "Blocked navigation to https://accounts.example.com/verify/<x>?email=<x>&code=<x>&utm_source=email");
  for (const secret of ["9f3c2a7b1e4d4c8a9b0e", "sam", "482913"]) assert.ok(!line.includes(secret), secret);
  assert.equal(blockedNavigation("https://tracker.example.net/pixel/sam.sample@example.com"), "Blocked navigation to https://tracker.example.net/pixel/<email>");
  assert.equal(blockedNavigation("file:///Users/sam/Downloads/Sam%20Sample%20statement.html"), "Blocked navigation to a file on this computer");
  assert.equal(blockedNavigation("not a url"), "Blocked navigation to an address that isn't one");
});

/** [what, body, status, kept address, made] */
const MADE: Array<[string, string, number, string, boolean]> = [
  ["the new customer, on a 200 (Furniture Row)", JSON.stringify({ customer: { emailAddresses: ["x"], id: 1, login: "x", registrationDate: "2026-10-12" } }), 200, "www.furniturerow.com/v1/customer/create", true],
  ["a 201 with the new user's id and tokens (Ocean State Job Lot)", JSON.stringify({ customerAccount: { userId: 7 }, accessToken: "t", userId: 7 }), 201, "www.oceanstatejoblot.com/user/create", true],
  ["success: true from the store's registration (Natura Bissé, on SFCC)", JSON.stringify({ success: true, target: "/us/en/account" }), 200, "www.naturabisse.com/on/demandware.store/<x>/en_US/Account-RegistrationForm", true],
  ["success: true with an empty error (Printique)", JSON.stringify({ verificationId: "v", success: true, errorCode: null, error: null }), 200, "www.printique.com/app/identity/api/register", true],
  ["success: false", JSON.stringify({ success: false, fields: {} }), 200, "www.example.com/Account-RegistrationForm", false],
  ["errors on its email (SeaWorld)", JSON.stringify({ success: true, errors: { email: "Please check your email address" } }), 200, "seaworld.com/api/sitecore/Account/DoSignUp", false],
  ["an error status", JSON.stringify({ customer: { id: 1 } }), 400, "www.example.com/api/register", false],
  ["a bot sensor's 201 {success} on a path of random letters (Akamai, Madewell)", JSON.stringify({ success: true }), 201, "www.madewell.com/hQgLrztv7h/VfHTReWeuK/1Xc9GSOkJ73VLVpabY/XiFNdAE/PjNfW/QVhQAAB", false],
  ["a password check on the register path (Walgreens)", JSON.stringify({ success: true }), 200, "www.walgreens.com/register/common/PasswordCheck", false],
  ["an email lookup (Eventbrite)", JSON.stringify({ exists: false, user: { id: 1 } }), 200, "www.eventbrite.com/api/v3/users/lookup/", false],
  ["a tracker's success on the site (Great Lakes Skipper)", JSON.stringify({ success: true }), 200, "www.greatlakesskipper.com/optimizeJs/bundle/track/", false],
  ["a create reply that names nothing made", JSON.stringify({ data: {}, meta: { feedback: [] } }), 200, "electra.trekbikes.com/us/en_US/register/", false],
  ["a create reply that isn't JSON", "<html></html>", 200, "www.example.com/register", false],
  ["errorCode 0 from SAP Customer Data Cloud's accounts.register (Jeep)", JSON.stringify({ callId: "c", errorCode: 0, apiVersion: 2, statusCode: 200, statusReason: "OK", time: "t" }), 200, "login-us.jeep.com/accounts.register", true],
  ["SAP Customer Data Cloud's pending verification", JSON.stringify({ callId: "c", errorCode: 206002, errorMessage: "Account Pending Verification", statusCode: 200 }), 200, "login-us.jeep.com/accounts.register", false],
  ["errorCode 0 from another request", JSON.stringify({ errorCode: 0 }), 200, "login-us.jeep.com/accounts.initRegistration", false],
];

for (const [what, body, status, url, made] of MADE) {
  test(`reply made: ${what}`, () => assert.equal(replyMade(body, status, url), made));
}

test("page address: a token in its path is taken out, words, slugs and short numbers stay (Stark Bro's)", () => {
  assert.equal(pageAddress("https://www.starkbros.com/account/activate/token/9f8e7d6c5b4a39281706f5e4d3c2b1a0"), "https://www.starkbros.com/account/activate/token/<x>");
  assert.equal(pageAddress("https://www.example.com/verify/Ab3kQ9zXw2LmT7"), "https://www.example.com/verify/<x>");
  assert.equal(pageAddress("https://www.achieve.com/get-started/loans/602/eligibility"), "https://www.achieve.com/get-started/loans/602/eligibility");
  assert.equal(pageAddress("https://www.example.com/p/garden-hose-12345"), "https://www.example.com/p/garden-hose-12345");
  assert.equal(replyAddress("https://www.example.com/api/confirm/Ab3kQ9zXw2LmT7"), "www.example.com/api/confirm/<x>");
});

test("hosts: every host the page asked, and those whose request failed outright, not cancelled", () => {
  const debug = Object.assign(new EventEmitter(), { sendCommand: async () => ({}) });
  const watch = watchReplies({ debugger: debug } as unknown as Parameters<typeof watchReplies>[0]);
  const sent = (id: string, url: string) => debug.emit("message", {}, "Network.requestWillBeSent", { requestId: id, type: "Image", request: { method: "GET", url } });
  sent("1", "https://www.example.com/signup");
  sent("2", "https://images.example-cdn.net/a.png");
  sent("3", "https://tracker.example.org/p.gif");
  sent("4", "data:image/png;base64,AAAA");
  debug.emit("message", {}, "Network.loadingFailed", { requestId: "2", errorText: "net::ERR_CONNECTION_REFUSED" });
  debug.emit("message", {}, "Network.loadingFailed", { requestId: "3", canceled: true });
  assert.deepEqual(watch.hosts(), { asked: ["images.example-cdn.net", "tracker.example.org", "www.example.com"], failed: ["images.example-cdn.net"] });
  watch.stop();
});

test("hosts: a request to an address that doesn't parse (Advance Auto Parts' analytics) is passed over, not thrown on", () => {
  const debug = Object.assign(new EventEmitter(), { sendCommand: async () => ({}) });
  const watch = watchReplies({ debugger: debug } as unknown as Parameters<typeof watchReplies>[0]);
  const bad = "https://we%20need%20this%20info/?event.customer_status=anonymous";
  assert.doesNotThrow(() => {
    debug.emit("message", {}, "Network.requestWillBeSent", { requestId: "1", type: "XHR", request: { method: "POST", url: bad } });
    debug.emit("message", {}, "Network.responseReceived", { requestId: "1", type: "XHR", response: { status: 500 } });
    debug.emit("message", {}, "Network.loadingFailed", { requestId: "1", errorText: "net::ERR_INVALID_URL" });
  });
  debug.emit("message", {}, "Network.requestWillBeSent", { requestId: "2", type: "Image", request: { method: "GET", url: "https://shop.example.com/a.png" } });
  assert.deepEqual(watch.hosts(), { asked: ["shop.example.com"], failed: [] });
  watch.stop();
});
