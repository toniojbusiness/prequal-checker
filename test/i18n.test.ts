import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { withoutContinue } from "../src/shared/handOff";
import { type Catalog, type Entry, formatList, formatMoney, formatNumber, LANGUAGES, languageFor, localize, LOCALES, msg, msgn, pluralKey, setLanguage, t, tf, tn, TRANSLATED, type Translated, addCatalog } from "../src/shared/i18n";
import { PRIVACY_IN_SHORT } from "../src/shared/legalSummary";
import { APP } from "../src/shared/locales/app";
import { GMAIL_GUIDE } from "../src/shared/locales/gmailGuide";
import { MESSAGES } from "../src/shared/locales/messages";
import { PHONE } from "../src/shared/locales/phone";
import { RELEASE_NOTES } from "../src/shared/locales/releaseNotes";
import { type CatalogName, catalogsFor, findKeys } from "./i18nKeys";

const CATALOGS: Record<CatalogName, Catalog> = { app: APP, messages: MESSAGES, gmailGuide: GMAIL_GUIDE, releaseNotes: RELEASE_NOTES, phone: PHONE };

const found = findKeys(process.cwd());
const wanted = catalogsFor(found, withoutContinue);

/** Each English string, and its entry: the desktop's, or the phone's where only it has one. */
const entries = new Map<string, Entry>();
for (const [name, catalog] of Object.entries(CATALOGS)) {
  for (const [key, entry] of Object.entries(catalog)) if (!entries.has(key) || name !== "phone") entries.set(key, entry);
}
const firstUse = (key: string) => found.uses.find((use) => use.key === key)?.at ?? "a hand-off without its Continue clause";

const placeholders = (text: string) => [...text.matchAll(/\{@?[A-Za-z][A-Za-z0-9]*\}/g)].map((m) => m[0]).sort();
/** The plural categories a language's count strings must each give: Spanish, French and Portuguese's "many" (a million's) falls back to "other". */
const categories = (language: Translated) => new Intl.PluralRules(LOCALES[language]).resolvedOptions().pluralCategories.filter((c) => !(c === "many" && ["es", "fr", "pt"].includes(language)));

test("the app's source passes its translation layer string literals alone", () => {
  assert.deepEqual(found.problems, []);
});

test("every string the app shows has every language, in its catalog", () => {
  const missing = (Object.keys(CATALOGS) as CatalogName[]).flatMap((name) => [...wanted[name]].filter((key) => !(key in CATALOGS[name])).map((key) => `${name}: ${firstUse(key)}: ${key}`));
  assert.deepEqual(missing, []);
  const incomplete = [...entries].flatMap(([key, entry]) => TRANSLATED.filter((language) => !entry[language]).map((language) => `${language}: ${key}`));
  assert.deepEqual(incomplete, []);
});

test("no catalog keeps a string nothing shows, or another catalog's", () => {
  const stale = (Object.keys(CATALOGS) as CatalogName[]).flatMap((name) => Object.keys(CATALOGS[name]).filter((key) => !wanted[name].has(key)).map((key) => `${name}: ${key}`));
  assert.deepEqual(stale, []);
});

test("a non-plural string has no |, which a count's key is split at", () => {
  assert.deepEqual(found.uses.filter((use) => !["tn", "tfn", "msgn"].includes(use.fn) && use.key.includes("|")).map((use) => use.at), []);
});

test("the sign-in screen's Privacy Policy in short is the policy's own In short, point for point", () => {
  const policy = readFileSync(path.join(process.cwd(), "legal/privacy-policy.md"), "utf8");
  const section = policy.slice(policy.indexOf("## In short"), policy.indexOf("## 1."));
  const points = [...section.matchAll(/^- (.+)$/gm)].map((m) => m[1]!.replace(/\*\*/g, "").replace(/\[([^\]]+)\]\([^)]+\)/g, "$1"));
  assert.deepEqual([...PRIVACY_IN_SHORT], points);
});

test("each translation keeps the English's placeholders, and a count's string gives its language's forms", () => {
  const wrong: string[] = [];
  for (const [key, entry] of entries) {
    const bar = key.indexOf("|");
    const plural = bar !== -1;
    const english = plural ? [key.slice(0, bar), key.slice(bar + 1)] : [key];
    const allowed = new Set(english.flatMap(placeholders));
    for (const language of TRANSLATED) {
      const value = entry[language];
      if (!value) continue;
      if (!plural) {
        if (typeof value !== "string") wrong.push(`${language}: ${key}: a string, not a count's forms`);
        else if (placeholders(value).join() !== placeholders(key).join()) wrong.push(`${language}: ${key}: ${value}`);
        continue;
      }
      const needed = categories(language);
      const forms = typeof value === "string" ? { other: value } : value;
      if (typeof value === "string" && needed.join() !== "other") wrong.push(`${language}: ${key}: needs the forms ${needed.join(", ")}`);
      else if (typeof value !== "string") for (const category of needed) if (!(category in value)) wrong.push(`${language}: ${key}: has no "${category}" form`);
      for (const [category, form] of Object.entries(forms)) {
        if (form === undefined) continue;
        if (placeholders(form).some((p) => !allowed.has(p))) wrong.push(`${language}: ${key}: its ${category} form adds a placeholder: ${form}`);
      }
      // Its "other" form, said of any count, names everything English's does.
      const other = placeholders(english[1]!);
      if (other.some((p) => !placeholders(forms.other).includes(p))) wrong.push(`${language}: ${key}: its other form drops a placeholder: ${forms.other}`);
    }
  }
  assert.deepEqual(wrong, []);
});

test("a translation isn't the English left as it is", () => {
  // Short names and units stay as they are (YOLO, OneProfile Run, "{minutes} min"); a sentence is translated.
  const words = (text: string) => text.replace(/\{@?[A-Za-z][A-Za-z0-9]*\}/g, "").match(/\p{L}+/gu)?.length ?? 0;
  const left = [...entries].flatMap(([key, entry]) =>
    words(key) < 4 ? [] : TRANSLATED.filter((language) => entry[language] === key).map((language) => `${language}: ${key}`));
  assert.deepEqual(left, []);
});

test("each language is offered in its own words, and every language has a locale", () => {
  assert.deepEqual(LANGUAGES.map((l) => l.code), ["en", "es", "zh", "vi", "tl", "ko", "fr", "pt", "ru"]);
  for (const { code } of LANGUAGES) assert.ok(new Intl.PluralRules(LOCALES[code]).resolvedOptions().locale);
});

test("the computer's language is the app's where it has it, else English", () => {
  assert.equal(languageFor(["es-MX", "en-US"]), "es");
  assert.equal(languageFor(["zh-Hans-CN"]), "zh");
  assert.equal(languageFor(["zh-TW", "ko-KR"]), "ko");
  assert.equal(languageFor(["zh-Hant-HK"]), "en");
  assert.equal(languageFor(["fil-PH"]), "tl");
  assert.equal(languageFor(["pt-PT"]), "pt");
  assert.equal(languageFor(["fr_CA"]), "fr");
  assert.equal(languageFor(["de-DE", "ja-JP"]), "en");
  assert.equal(languageFor([]), "en");
});

const TEST: Catalog = {
  "Save changes": { es: "Guardar cambios", zh: "保存更改", vi: "Lưu thay đổi", tl: "I-save ang mga pagbabago", ko: "변경 사항 저장", fr: "Enregistrer", pt: "Salvar alterações", ru: "Сохранить" },
  "Ends in {last4}": { es: "Termina en {last4}", zh: "尾号 {last4}", vi: "Kết thúc bằng {last4}", tl: "Nagtatapos sa {last4}", ko: "끝자리 {last4}", fr: "Se termine par {last4}", pt: "Termina em {last4}", ru: "Заканчивается на {last4}" },
  [pluralKey("{n} site", "{n} sites")]: {
    es: { one: "{n} sitio", other: "{n} sitios" }, zh: "{n} 个网站", vi: "{n} trang web", tl: { one: "{n} site", other: "{n} na site" }, ko: "사이트 {n}개",
    fr: { one: "{n} site", other: "{n} sites" }, pt: { one: "{n} site", other: "{n} sites" }, ru: { one: "{n} сайт", few: "{n} сайта", many: "{n} сайтов", other: "{n} сайта" },
  },
  "{site} needs you": { es: "{site} te necesita", zh: "{site} 需要您", vi: "{site} cần bạn", tl: "Kailangan ka ng {site}", ko: "{site}에서 확인이 필요합니다", fr: "{site} a besoin de vous", pt: "{site} precisa de você", ru: "{site} ждёт вас" },
  "The site didn't move on.{@said}{@missing} Fix anything it highlighted.": { es: "El sitio no avanzó.{@said}{@missing} Corrige lo que marcó.", zh: "网站没有继续。{@said}{@missing}请修正它标出的内容。", vi: "Trang không đi tiếp.{@said}{@missing} Hãy sửa những gì nó đánh dấu.", tl: "Hindi umusad ang site.{@said}{@missing} Ayusin ang anumang minarkahan nito.", ko: "사이트가 넘어가지 않았습니다.{@said}{@missing} 표시된 부분을 고치세요.", fr: "Le site n’a pas avancé.{@said}{@missing} Corrigez ce qu’il a signalé.", pt: "O site não avançou.{@said}{@missing} Corrija o que ele destacou.", ru: "Сайт не перешёл дальше.{@said}{@missing} Исправьте то, что он выделил." },
  "It said: \"{text}\".": { es: "Dijo: «{text}».", zh: "它说：“{text}”。", vi: "Nó báo: \"{text}\".", tl: "Sinabi nito: \"{text}\".", ko: "사이트 메시지: \"{text}\".", fr: "Il a répondu : « {text} ».", pt: "Ele disse: \"{text}\".", ru: "Он ответил: «{text}»." },
  [pluralKey("It still needs {n} answer.", "It still needs {n} answers.")]: {
    es: { one: "Aún falta {n} respuesta.", other: "Aún faltan {n} respuestas." }, zh: "还缺 {n} 个答案。", vi: "Vẫn còn thiếu {n} câu trả lời.", tl: { one: "Kulang pa ng {n} sagot.", other: "Kulang pa ng {n} na sagot." }, ko: "답변 {n}개가 더 필요합니다.",
    fr: { one: "Il manque encore {n} réponse.", other: "Il manque encore {n} réponses." }, pt: { one: "Ainda falta {n} resposta.", other: "Ainda faltam {n} respostas." }, ru: { one: "Не хватает {n} ответа.", few: "Не хватает {n} ответов.", many: "Не хватает {n} ответов.", other: "Не хватает {n} ответа." },
  },
};

test("t, tn and tf say a string in the language, its placeholders and counts in the language's way", () => {
  addCatalog(TEST);
  try {
    setLanguage("en");
    assert.equal(t("Save changes"), "Save changes");
    assert.equal(tn(1, "{n} site", "{n} sites"), "1 site");
    assert.equal(tn(1234, "{n} site", "{n} sites"), "1,234 sites");
    setLanguage("es");
    assert.equal(t("Save changes"), "Guardar cambios");
    assert.equal(t("Ends in {last4}", { last4: "6789" }), "Termina en 6789");
    assert.equal(tn(1, "{n} site", "{n} sites"), "1 sitio");
    assert.equal(tn(3, "{n} site", "{n} sites"), "3 sitios");
    assert.equal(t("Nothing has this"), "Nothing has this");
    setLanguage("ru");
    assert.deepEqual([1, 3, 5, 21].map((n) => tn(n, "{n} site", "{n} sites")), ["1 сайт", "3 сайта", "5 сайтов", "21 сайт"]);
    assert.match(tn(1234, "{n} site", "{n} sites"), /^1\s234 сайта$/);
    setLanguage("fr");
    assert.deepEqual(tf("Ends in {last4}", { last4: { node: true } }), ["Se termine par ", { node: true }]);
  } finally {
    setLanguage("en");
  }
});

test("localize finds a main-process message's template, its values kept and its messages translated", () => {
  addCatalog(TEST);
  try {
    const said = msg("It said: \"{text}\".", { text: "Enter a valid ZIP" });
    const missing = msgn(2, "It still needs {n} answer.", "It still needs {n} answers.");
    const message = msg("The site didn't move on.{@said}{@missing} Fix anything it highlighted.", { said: ` ${said}`, missing: ` ${missing}` });
    assert.equal(message, "The site didn't move on. It said: \"Enter a valid ZIP\". It still needs 2 answers. Fix anything it highlighted.");
    setLanguage("en");
    assert.equal(localize(message), message);
    setLanguage("es");
    assert.equal(localize(message), "El sitio no avanzó. Dijo: «Enter a valid ZIP». Aún faltan 2 respuestas. Corrige lo que marcó.");
    assert.equal(localize(msg("The site didn't move on.{@said}{@missing} Fix anything it highlighted.", { said: "", missing: ` ${msgn(1, "It still needs {n} answer.", "It still needs {n} answers.")}` })), "El sitio no avanzó. Aún falta 1 respuesta. Corrige lo que marcó.");
    assert.equal(localize(msg("{site} needs you", { site: "Wells Fargo" })), "Wells Fargo te necesita");
    // A message the catalogs lack in a message placeholder is kept as it is.
    assert.equal(localize("The site didn't move on. Something new. Fix anything it highlighted."), "El sitio no avanzó. Something new. Corrige lo que marcó.");
    assert.equal(localize("Nothing has this message"), "Nothing has this message");
    setLanguage("ru");
    assert.equal(localize(msgn(5, "It still needs {n} answer.", "It still needs {n} answers.")), "Не хватает 5 ответов.");
  } finally {
    setLanguage("en");
  }
});

test("numbers, money and lists in each language's way", () => {
  try {
    setLanguage("en");
    assert.equal(formatNumber(1234), "1,234");
    assert.equal(formatMoney(19900), "$199.00");
    assert.equal(formatMoney(19900, true), "$199");
    assert.equal(formatList(["a", "b", "c"]), "a, b and c");
    setLanguage("es");
    assert.equal(formatMoney(19900, true), "$199");
    assert.equal(formatList(["a", "b", "c"]), "a, b y c");
    setLanguage("fr");
    assert.match(formatMoney(19900), /^199,00\s\$US$/);
    setLanguage("pt");
    assert.match(formatMoney(123456), /^US\$\s1\.234,56$/);
  } finally {
    setLanguage("en");
  }
});
