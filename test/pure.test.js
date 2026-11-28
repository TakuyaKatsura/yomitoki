// 作品の AI を使わない部品の試験（npm test・Node の組み込みの試験の道具だけを使う）
// 何を確かめる: ④ 伏せる係（redact.js）・⑨ 日付係（dates.js）・JSON の読み取り（parse-json.js）・文字の整え（text-tidy.js）
// 書類の中身は練習 03 の架空の書類と同じ形（名前は「見本 花子」、電話は 000-…）
import { test } from "node:test";
import assert from "node:assert/strict";
import { redact, totalCount } from "../src/redact.js";
import { japaneseDateToIso, parseWrittenDate, daysUntil, isRealIsoDate } from "../src/dates.js";
import { STRINGS } from "../src/i18n.js";
import { parseJsonAnswer } from "../src/parse-json.js";
import { tidyJapanese } from "../src/text-tidy.js";

const SAMPLE = [
  "市民税・県民税 納税通知書",
  "〒000-0001 架空市中央区本町1丁目2-3",
  "見本 花子 様",
  "納期限 令和8年12月25日",
  "お問い合わせ 架空市役所 税務課 電話 000-000-0000",
  "架空市長 見本 太郎",
].join("\n");

test("④ 決まった形と端末の AI の名前で、名前・住所・電話・郵便番号を伏せる", () => {
  const { text, counts } = redact(SAMPLE, { names: ["見本 花子"], addresses: [] });
  assert.ok(!text.includes("花子"));
  assert.ok(!text.includes("太郎"));
  assert.ok(!text.includes("000-000-0000"));
  assert.ok(!text.includes("000-0001"));
  assert.ok(!text.includes("本町1丁目"));
  assert.ok(text.includes("[名前] 様"));
  assert.ok(text.includes("令和8年12月25日"), "期限の日付は消さない");
  assert.ok(text.includes("税務課"), "送り主の部署は消さない");
  assert.equal(counts.phone, 1);
  assert.equal(counts.postal, 1);
  assert.equal(counts.address, 1);
  assert.equal(counts.name, 2);
  assert.equal(totalCount(counts), 5);
});

test("④ 端末の AI が日付や札を挙げても、名前として使わない", () => {
  const { text, counts } = redact("提出期限 12月4日\n[名前] 様", { names: ["12月4日", "[名前]", "名前", "様", "a"], addresses: ["令和8年12月25日"] });
  assert.ok(text.includes("12月4日"));
  assert.equal(text, "提出期限 12月4日\n[名前] 様", "日付も、すでに付いた札も、そのまま残す");
  assert.equal(totalCount(counts), 0);
});

test("④ 端末の AI が挙げた名前は、本文の別の所に出てきても全部伏せる", () => {
  const { text, counts } = redact(tidyJapanese("保護者 山田 一郎\n山田 一郎 さんへ"), { names: ["山田 一郎"], addresses: [] });
  assert.ok(!text.includes("一郎"));
  assert.equal(counts.name, 2);
});

test("④ 「皆様」は名前として伏せない", () => {
  const { text } = redact("住民の皆様へ", []);
  assert.equal(text, "住民の皆様へ");
});

test("⑨ 和暦・西暦・年の無い日付を西暦にする", () => {
  assert.equal(japaneseDateToIso("令和8年12月25日"), "2026-12-25");
  assert.equal(japaneseDateToIso("2026年12月10日"), "2026-12-10");
  assert.equal(japaneseDateToIso("１２月４日（金）", new Date(2026, 10, 26)), "2026-12-04");
  assert.equal(japaneseDateToIso("1月5日", new Date(2026, 10, 26)), "2027-01-05");
  assert.equal(japaneseDateToIso(""), "");
});

test("JSON の読み取り: 囲みや前後の文があっても読む・形が違えば止める", () => {
  assert.deepEqual(parseJsonAnswer('```json\n{"names":["a"]}\n```'), { names: ["a"] });
  assert.deepEqual(parseJsonAnswer('はい: {"names":[]} 以上'), { names: [] });
  assert.throws(() => parseJsonAnswer("[1,2]"));
  assert.throws(() => parseJsonAnswer("no json"));
});

test("文字の整え: 日本語の間の空白を消し、数字の間の読み違えた線を「-」にする", () => {
  assert.equal(tidyJapanese("納 税 通 知 書"), "納税通知書");
  assert.equal(tidyJapanese("000一000ー0000"), "000-000-0000");
  assert.equal(tidyJapanese("１丁目"), "1丁目");
});

// ここから: 独立レビュー（2026-11-26）の指摘の回帰試験。本番と同じく「整える → 伏せる」の順で通す
const pipeline = (text, ai) => redact(tidyJapanese(text), ai);

test("④ 「日・月」を含む名前・様付きで挙げた名前も伏せる（重大-1）", () => {
  const { text, counts } = pipeline("保護者 日高 一郎\n児童 望月 さくら 様", { names: ["日高 一郎", "望月さくら様"], addresses: [] });
  assert.ok(!text.includes("日高") && !text.includes("望月"));
  assert.equal(counts.name, 2);
});

test("④ 端末の AI が挙げた住所は、数字や全角の数字があっても伏せる（重大-1）", () => {
  for (const address of ["架空市本町123番地4号", "架空市中央区本町1-2-3", "架空市中央区本町１丁目２－３"]) {
    const { text, counts } = pipeline(`住所 ${address}`, { names: [], addresses: [address] });
    assert.equal(text, "住所[住所]", address);
    assert.equal(counts.address, 1);
  }
});

test("④ 区切りの無い・空白やかっこで区切った電話番号も伏せ、金額や日付は残す（中-4）", () => {
  const { text, counts } = pipeline("携帯 090 1234 5678\n電話 03(1234)5678\n09012345678\n金額 18,700 円\n令和 8 年 12 月 25 日", { names: [], addresses: [] });
  assert.equal(counts.phone, 3);
  assert.ok(text.includes("18,700"));
  assert.ok(text.includes("令和8年12月25日"));
});

test("④ 「お客様各位」「保護者様」は名前として伏せない（小-4）", () => {
  const { text, counts } = pipeline("お客様各位\n保護者様", { names: [], addresses: [] });
  assert.equal(text, "お客様各位\n保護者様");
  assert.equal(totalCount(counts), 0);
});

test("⑨ ありえない日付は空にし、年を推し量った時は印を付ける（中-3・小-2）", () => {
  assert.equal(japaneseDateToIso("2月30日", new Date(2026, 10, 26)), "");
  assert.equal(japaneseDateToIso("令和8年13月40日"), "");
  assert.deepEqual(parseWrittenDate("11月20日", new Date(2026, 10, 26)), { iso: "2027-11-20", yearGuessed: true });
  assert.deepEqual(parseWrittenDate("令和8年12月25日"), { iso: "2026-12-25", yearGuessed: false });
});

// ここから: Codex の指摘（2026-11-26）の回帰試験
test("④ 外国の人の長い名前も、端末の AI が挙げれば伏せる（P1）", () => {
  const { text, counts } = pipeline("Christopher Smith 様\nクリストファー・アレクサンダー・スミス 様", {
    names: ["Christopher Smith", "クリストファー・アレクサンダー・スミス"],
    addresses: [],
  });
  assert.equal(text, "[名前] 様\n[名前]様", "名前のどの部分も残さない");
  assert.equal(counts.name, 2);
});

test("④ 文の中の役職の後ろは名前として消さず、署名の行だけ伏せる（P2）", () => {
  for (const line of ["申込書は12月4日までに園長に提出してください。", "市長選挙の投票日は令和8年12月25日です。"]) {
    const { text, counts } = pipeline(line, { names: [], addresses: [] });
    assert.equal(text, line);
    assert.equal(totalCount(counts), 0);
  }
  const { text } = pipeline("架空市長 見本 太郎\n本文", { names: [], addresses: [] });
  assert.ok(!text.includes("太郎"));
  assert.ok(text.includes("本文"));
});

// ここから: Gemini の指摘（2026-11-26）の回帰試験
test("⑨ ほかの年の書き方・0 年・2月29日（Gemini）", () => {
  const today = new Date(2026, 10, 26);
  assert.equal(japaneseDateToIso("昭和60年5月1日", today), "");
  assert.equal(japaneseDateToIso("R8年12月25日", today), "");
  assert.equal(japaneseDateToIso("令和0年12月25日", today), "");
  assert.deepEqual(parseWrittenDate("2月30日", today), { iso: "", yearGuessed: false });
  assert.deepEqual(parseWrittenDate("2月29日", today), { iso: "2028-02-29", yearGuessed: true });
});

test("④ 「様式」は名前として消さず、線の無い郵便番号は伏せる（Codex）", () => {
  const line = "申請書は指定の様式で提出してください。";
  assert.equal(pipeline(line, { names: [], addresses: [] }).text, line);
  const { text, counts } = pipeline("〒１６００００１ 架空市本町2丁目8-1", { names: [], addresses: ["架空市本町2丁目8-1"] });
  assert.equal(text, "[郵便番号][住所]");
  assert.equal(counts.postal, 1);
});

test("⑨ 期限まで何日か（#21）", () => {
  const today = new Date(2026, 10, 28); // 2026-11-28
  assert.equal(daysUntil("2026-12-25", today), 27);
  assert.equal(daysUntil("2026-11-28", today), 0);
  assert.equal(daysUntil("2026-11-27", today), -1);
  assert.equal(daysUntil("2027-01-01", today), 34, "年をまたいでも数える");
  assert.equal(daysUntil("", today), null);
  assert.equal(daysUntil("令和8年12月25日", today), null, "西暦の形でない物は数えない");
  assert.equal(daysUntil("2026-02-30", today), null, "実在しない日は数えない（3/2 に繰り上げない）");
  assert.equal(daysUntil("2026-13-01", today), null);
});

test("⑨ 実在する日付か（AI が直した日付の確かめ）", () => {
  assert.equal(isRealIsoDate("2026-12-25"), true);
  assert.equal(isRealIsoDate("2028-02-29"), true, "うるう年");
  assert.equal(isRealIsoDate("2026-02-29"), false);
  assert.equal(isRealIsoDate("2026-02-30"), false);
  assert.equal(isRealIsoDate("2026-12-25T00:00"), false);
  assert.equal(isRealIsoDate(undefined), false);
});

test("画面の言葉: 期限までの日数の単数・複数（#21）", () => {
  const en = STRINGS.en.dueIn;
  assert.equal(en(0), "Due today");
  assert.equal(en(1), "1 day left");
  assert.equal(en(2), "2 days left");
  assert.equal(en(-1), "1 day overdue");
  assert.equal(en(-3), "3 days overdue");
  assert.equal(STRINGS.ja.dueIn(-3), "3 日過ぎています");
});

test("画面の言葉: 英語と日本語で同じキーがそろっている", () => {
  const keys = (o) => Object.keys(o).sort();
  assert.deepEqual(keys(STRINGS.en), keys(STRINGS.ja));
  for (const k of ["status", "errors", "docTypes", "kinds", "blockedReason"]) assert.deepEqual(keys(STRINGS.en[k]), keys(STRINGS.ja[k]), k);
  assert.equal(STRINGS.en.samples.length, STRINGS.ja.samples.length);
});
