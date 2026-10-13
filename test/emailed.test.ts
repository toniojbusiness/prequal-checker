// Reading a sign-up's code or link out of an email, with made-up emails: no real email content.
import assert from "node:assert/strict";
import { test } from "node:test";
import booking from "../src/main/sites/booking-signup";
import eventbrite from "../src/main/sites/eventbrite-signup";
import { emailKind, emailText, extractCode, extractLink, fromSender, htmlToText, messagesSearch, searchQuery, senderAddress, unsubscribeLink, type EmailKind, type GmailMessage, type MessagePart } from "../src/main/gmail/extract";

const b64url = (s: string) => Buffer.from(s, "utf8").toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

/** A message as Gmail's API gives it, with a plain-text and/or an HTML part. */
function message({ from = "Example <no-reply@example.com>", subject = "", text, html }: { from?: string; subject?: string; text?: string; html?: string }): GmailMessage {
  const parts: MessagePart[] = [];
  if (text !== undefined) parts.push({ mimeType: "text/plain", body: { data: b64url(text) } });
  if (html !== undefined) parts.push({ mimeType: "text/html", body: { data: b64url(html) } });
  return {
    id: "m1",
    internalDate: "1767225600000",
    payload: { mimeType: "multipart/alternative", headers: [{ name: "From", value: from }, { name: "Subject", value: subject }], parts },
  };
}

const code = (m: GmailMessage, pattern?: RegExp) => extractCode(emailText(m), pattern);

/** [what, email, the code it holds or null] */
const CODES: Array<[string, GmailMessage, string | null]> = [
  ["a plain-text code after its words", message({ text: "Hi Alex,\n\nYour verification code is 482913. It expires in 10 minutes." }), "482913"],
  ["a code before its words (Shopify's subject)", message({ subject: "582014 is your verification code", text: "Use it to sign in to Example Store." }), "582014"],
  ["a code in the subject, the body holding an address and phone", message({ subject: "Your Example code: 7731", html: "<p>Thanks for joining.</p><p>Example Corp, 999 Lake Dr, Issaquah, WA 98027</p><p>(800) 555-2678</p>" }), "7731"],
  ["a code in an HTML table, styles and all", message({ html: "<html><head><style>.x{color:#123456}</style></head><body><table><tr><td>Enter this one-time code</td></tr><tr><td style=\"font-size:32px\"><b>90&#56;17</b></td></tr></table><p>&copy; 2026 Example</p></body></html>" }), "90817"],
  ["a code split into two groups", message({ text: "Your passcode: 123 456" }), "123456"],
  ["a code with an order number and amount about", message({ text: "Order #12345678 of $1234 is on its way. To verify your email, enter code 66104." }), "66104"],
  ["a code, then a phone number to call", message({ text: "Code: 314159\nIf you didn't request this code, call 1-800-555-1234." }), "314159"],
  ["an 8-digit code (Nike's)", message({ text: "Here's your one-time code\n\n87654321\n\nIt's valid for 15 minutes." }), "87654321"],
  ["a plain-text part holding HTML tags, the code far down in blank lines (Harris Teeter)", message({ text: `Hi Alex,\r\n\r\n \r\n \r\n<span style='font-weight:bold;'>Verify Your Email</span>\r\n\r\n To finish creating your Example.com account, enter this verification code on Example.com:\r\n${"\r\n \r\n".repeat(8)} <span style='font-weight:bold;'>604918</span>\r\n${"\r\n \r\n".repeat(6)} For security, this code expires in 20 minutes.` }), "604918"],
  ["a code in the HTML only, the plain-text part leaving it out (Tractor Supply)", message({ subject: "Verify Your Account", text: "Account Verification\nUse the one-time code we sent to finish signing up.\nThe code expires in 10 minutes.", html: "<p>Account Verification</p><p>Your one-time code is:</p><p><b>739204</b></p><p>It expires in 10 minutes.</p>" }), "739204"],
  ["a code on its own line, two sentences after its words (MyDisney)", message({ subject: "Your one-time passcode for Example World", html: "<p>Your one-time passcode for Example World</p><p>Use this passcode to verify your identity when you sign in to the Example World website or its app. It will expire in 15 minutes.</p><p>482901</p><p>If you did not request this, you can ignore this email.</p>" }), "482901"],
  ["a welcome email with no code", message({ subject: "Welcome to Example", text: "Your account is ready. Questions? Call 425-555-0100. © 2026 Example, 98027." }), null],
  ["a number far from any code word", message({ text: `Use your code at checkout.${" Lots of other news here.".repeat(10)} Member since 2019.` }), null],
];

for (const [what, m, expected] of CODES) {
  test(`code: ${what} -> ${expected ?? "none"}`, () => assert.equal(code(m), expected));
}

test("code: a site's own pattern, its first group", () => {
  const m = message({ text: "Your sign-in key is K7Q-2ZP. It works once." });
  assert.equal(code(m, /sign-in key is ([A-Z0-9]{3}-[A-Z0-9]{3})/), "K7Q2ZP");
  assert.equal(code(m, /code is (\d+)/), null);
});

test("code: Booking.com's code of capital letters and digits, from its subject, not the order of its body", () => {
  const m = message({
    from: '"Booking.com" <noreply-iam@booking.com>',
    subject: "Booking.com \u2013 4KQZ7B is your verification code",
    html: "<p>Verify your email address</p><p>Enter this verification code to continue.</p><p style=\"font-size:28px\">4KQZ7B</p><p>This code expires in 15 minutes.</p>",
  });
  // The default finds only digits: that is why Booking.com's code went to the user.
  assert.equal(code(m), null);
  assert.equal(code(m, booking.emailed && "code" in booking.emailed ? booking.emailed.code : undefined), "4KQZ7B");
});

/** An HTML email with the links every brand's email carries, and its verification link. */
const LINK_HTML = `<p><a href="https://www.example.com/"><img alt="Example"></a></p>
<p>Thanks for creating your account.</p>
<p><a href="https://www.example.com/account/verify?token=abc123&amp;u=42" style="background:#000">Verify your email</a></p>
<p><a href="https://www.example.com/help">Help</a> | <a href="https://www.example.com/unsubscribe?u=42">Unsubscribe</a> | <a href="https://www.facebook.com/example">Facebook</a></p>`;

test("link: the verification link, entities decoded, not the logo, help or unsubscribe links", () => {
  assert.equal(extractLink(emailText(message({ html: LINK_HTML })), "example.com"), "https://www.example.com/account/verify?token=abc123&u=42");
});

test("link: a subdomain's link counts; a look-alike domain, another domain or http never does", () => {
  const on = (href: string, words = "Confirm your account") => extractLink(emailText(message({ html: `<a href="${href}">${words}</a>` })), "example.com");
  assert.equal(on("https://click.e.example.com/c?q=1"), "https://click.e.example.com/c?q=1");
  assert.equal(on("https://notexample.com/verify?t=1"), null);
  assert.equal(on("https://u123.ct.sendgrid.net/ls/click?upn=abc"), null);
  assert.equal(on("http://www.example.com/verify?t=1"), null);
});

test("link: in plain text, on the line after its words", () => {
  const m = message({ text: "Welcome!\n\nConfirm your email address:\nhttps://accounts.example.com/confirm/9f8e7d\n\nUnsubscribe: https://www.example.com/unsubscribe" });
  assert.equal(extractLink(emailText(m), "example.com"), "https://accounts.example.com/confirm/9f8e7d");
});

test("link: none that reads like a verification, or a site's own pattern", () => {
  const html = '<a href="https://www.example.com/">Shop now</a> <a href="https://www.example.com/r/AbC9">Click here</a>';
  assert.equal(extractLink(emailText(message({ html })), "example.com"), null);
  assert.equal(extractLink(emailText(message({ html })), "example.com", /\/r\/\w+$/), "https://www.example.com/r/AbC9");
});

test("sender: an address exactly, or a domain with its subdomains, never a look-alike or a display name", () => {
  assert.equal(senderAddress('"Example Store" <No-Reply@Example.com>'), "no-reply@example.com");
  assert.equal(senderAddress("hello@mail.example.com"), "hello@mail.example.com");
  assert.ok(fromSender("Example <no-reply@example.com>", ["example.com"]));
  assert.ok(fromSender("Example <hello@email.example.com>", ["example.com"]));
  assert.ok(fromSender("Store <store+123@t.shopifyemail.com>", ["example.com", "shopifyemail.com"]));
  assert.ok(fromSender("Example <codes@example.com>", ["codes@example.com"]));
  assert.ok(!fromSender("Example <news@example.com>", ["codes@example.com"]));
  assert.ok(!fromSender("Example <no-reply@notexample.com>", ["example.com"]));
  assert.ok(!fromSender("example.com <attacker@elsewhere.net>", ["example.com"]));
  assert.ok(!fromSender("", ["example.com"]));
});

test("search: only the senders, only since a minute before the run's moment", () => {
  const since = Date.UTC(2026, 0, 1, 12, 0, 0);
  assert.equal(searchQuery(["example.com"], since), `from:example.com after:${since / 1000 - 60}`);
  assert.equal(searchQuery(["example.com", "shopifyemail.com"], since), `(from:example.com OR from:shopifyemail.com) after:${since / 1000 - 60}`);
});

test("search: the message list takes Spam in too, with the same senders and time", () => {
  const since = Date.UTC(2026, 0, 1, 12, 0, 0);
  const url = new URL(messagesSearch(["example.com", "shopifyemail.com"], since, 10), "https://gmail.googleapis.com/gmail/v1/users/me");
  assert.equal(url.pathname, "/messages");
  assert.equal(url.searchParams.get("q"), searchQuery(["example.com", "shopifyemail.com"], since));
  assert.equal(url.searchParams.get("maxResults"), "10");
  assert.equal(url.searchParams.get("includeSpamTrash"), "true");
});

test("text: nested parts and base64url bodies are read; attachments aren't", () => {
  const nested: GmailMessage = {
    id: "m2",
    payload: {
      mimeType: "multipart/mixed",
      headers: [{ name: "subject", value: "Hi" }],
      parts: [
        { mimeType: "multipart/alternative", parts: [{ mimeType: "text/plain", body: { data: b64url("Ünïcode code 2468 ~~>>??") } }] },
        { mimeType: "application/pdf", body: {} },
      ],
    },
  };
  const text = emailText(nested);
  assert.equal(text.subject, "Hi");
  assert.equal(text.text, "Ünïcode code 2468 ~~>>??");
  assert.equal(htmlToText("<p>a&nbsp;b</p><script>x()</script><br>c&#x2F;d"), "a b\nc/d");
});

/** [subject, its kind]: made-up subjects of the kinds sign-ups send. */
const KINDS: Array<[string, EmailKind]> = [
  ["Welcome to Example Rewards!", "welcome"],
  ["Thanks for joining Example", "welcome"],
  ["Your Example account has been created", "welcome"],
  ["You're in! Here's your member number", "welcome"],
  ["Enrollment complete", "welcome"],
  ["582014 is your verification code", "code"],
  ["Welcome! Please verify your email", "code"],
  ["Confirm your email address", "code"],
  ["Your one-time passcode", "code"],
  ["Activate your account", "code"],
  ["40% off everything this weekend", "other"],
  ["New arrivals you'll love", "other"],
  ["", "other"],
];

for (const [subject, kind] of KINDS) {
  test(`an email titled "${subject}" counts as ${kind}`, () => assert.equal(emailKind(subject), kind));
}

test("code: Eventbrite's code of capital letters and digits, on a line of its own under its words", () => {
  const pattern = eventbrite.emailed && "code" in eventbrite.emailed ? eventbrite.emailed.code : undefined;
  const email = (c: string) => message({
    from: "Eventbrite <noreply@login.eventbrite.com>",
    subject: "Your Eventbrite verification code",
    text: `Hi there,\r\n\r\nEnter this code to verify your email.\r\n\r\n${c}\r\n\r\nIt expires in 10 minutes. Didn't ask for it? Ignore this email.\r\n\r\nEventbrite, 95 Third Street, San Francisco, CA 94103`,
  });
  // The default finds only digits: that is why Eventbrite's code was never typed.
  assert.equal(code(email("4KQZBM")), null);
  assert.equal(code(email("4KQZBM"), pattern), "4KQZBM");
  assert.equal(code(email("QWZBMT"), pattern), "QWZBMT");
  assert.equal(code(message({ text: "Welcome to Eventbrite.\r\n\r\nTICKET\r\n" }), pattern), null);
});

test("code: Eventbrite's code a few lines under the words that name it, digits only too", () => {
  const pattern = eventbrite.emailed && "code" in eventbrite.emailed ? eventbrite.emailed.code : undefined;
  const email = (c: string) => message({
    from: "Eventbrite <noreply@order.eventbrite.com>",
    subject: "Your Eventbrite one-time code",
    text: `Here's your one-time code\r\n\r\nUse this code to log in, it expires in 10 minutes.\r\n\r\nIt expires in 10 minutes.\r\n\r\n${c}\r\n\r\nDidn't ask for it? Ignore this email.`,
  });
  assert.equal(code(email("482913"), pattern), "482913");
  assert.equal(code(email("4KQZBM"), pattern), "4KQZBM");
});

test("an unsubscribe link: the List-Unsubscribe header's https address first, with its one-click offer", () => {
  const listed = message({ html: '<a href="https://shop.example.com/unsubscribe?u=1">Unsubscribe</a>' });
  listed.payload!.headers!.push({ name: "List-Unsubscribe", value: "<mailto:leave@example.com>, <https://list.example.net/u/abc>" }, { name: "List-Unsubscribe-Post", value: "List-Unsubscribe=One-Click" });
  assert.deepEqual(unsubscribeLink(listed), { href: "https://list.example.net/u/abc", oneClick: true });
});

test("an unsubscribe link without the header: the body's link that says so, else none", () => {
  const html = '<a href="https://shop.example.com/deals">Shop deals</a> <a href="https://click.example.com/x?y=1&amp;z=2">Unsubscribe</a>';
  assert.deepEqual(unsubscribeLink(message({ html })), { href: "https://click.example.com/x?y=1&z=2", oneClick: false });
  assert.deepEqual(unsubscribeLink(message({ text: "Stop these: https://shop.example.com/email/unsubscribe/abc" })), { href: "https://shop.example.com/email/unsubscribe/abc", oneClick: false });
  assert.equal(unsubscribeLink(message({ html: '<a href="https://shop.example.com/deals">Shop deals</a>', text: "Thanks!" })), null);
});
