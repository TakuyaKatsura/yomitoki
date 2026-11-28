// 作品の日付係（図の ⑨。練習 03 の dates.js に、ありえない日付の確かめと「年を推し量った」印を足した）
// 何をする: 書類に書いてあるとおりの日付（「令和8年12月25日」「12月4日（金）」「2026年12月10日」）を
//           2026-12-25 の形の西暦にする。AI に西暦へ直させると数字を取り違えたので（11/24 の実験・書類 5）、
//           AI には「写すだけ」をさせ、直すのはこのコードがする
// いつ動く: main.js がクラウドの答えを受け取るたびに呼ぶ。AI は使わない

// 和暦の元年（令和元年 = 2019 年）。令和 N 年 = 2018 + N
const ERA_START = { 令和: 2018, 平成: 1988 };

// 全角の数字を半角にする（「１２月４日」も読めるように）
function toHalfWidth(s) {
  return s.replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0));
}

const pad = (n) => String(n).padStart(2, "0");

// 写した日付を西暦にする。返り値: { iso: "2026-12-25" か ""（読めない・ありえない日付）, yearGuessed: 年を推し量ったか }
// today は「年が書いていない日付」の年を決めるのに使う（今日より後で最初に来るその日）。既定は日本の今日
export function parseWrittenDate(written, today = tokyoToday()) {
  const s = toHalfWidth(String(written ?? "")).replace(/\s/g, "");
  const none = { iso: "", yearGuessed: false };
  if (!s) return none;

  // ① 令和8年12月25日 のような和暦
  // 0 年は無いので 1 から（令和0年 を 2018 年にしない＝Gemini の指摘）
  let m = s.match(/(令和|平成)([1-9]\d?|元)年(\d{1,2})月(\d{1,2})日/);
  if (m) {
    const year = ERA_START[m[1]] + (m[2] === "元" ? 1 : Number(m[2]));
    return { iso: toIso(year, Number(m[3]), Number(m[4])), yearGuessed: false };
  }
  // ② 2026年12月10日 のような西暦
  m = s.match(/(\d{4})年(\d{1,2})月(\d{1,2})日/);
  if (m) return { iso: toIso(Number(m[1]), Number(m[2]), Number(m[3])), yearGuessed: false };
  // 上の 2 つ以外の年の書き方（昭和60年・R8年・26年）がある時は、年が無い扱いにしない（Gemini の指摘）
  if (/年/.test(s)) return none;
  // ③ 12月4日 のように年が無い日付 → 今日より後で最初に来る日（推し量りなので画面で注記する）
  m = s.match(/(\d{1,2})月(\d{1,2})日/);
  if (m) {
    const month = Number(m[1]);
    const day = Number(m[2]);
    const y = today.getFullYear();
    const start = new Date(y, today.getMonth(), today.getDate());
    // 今日より後で最初にあるその日を探す（2月29日は次のうるう年まで探す）
    for (let year = y; year <= y + 4; year++) {
      const iso = toIso(year, month, day);
      if (iso && new Date(year, month - 1, day) >= start) return { iso, yearGuessed: true };
    }
  }
  return none;
}

// 日本の今日（年月日だけ）。日本以外の時刻の PC でも、クラウドへの頼み方の「今日」とそろえる（Gemini の指摘）
function tokyoToday() {
  const [y, m, d] = new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Tokyo" }).split("-").map(Number);
  return new Date(y, m - 1, d);
}

// 前と同じ呼び方（西暦の文字だけ返す）。練習 03 と試験で使う
export function japaneseDateToIso(written, today = tokyoToday()) {
  return parseWrittenDate(written, today).iso;
}

// 年月日を 2026-12-25 にする。ありえない日付（2月30日・13月）は "" にする（独立レビュー 小-2）
function toIso(year, month, day) {
  const d = new Date(Date.UTC(year, month - 1, day));
  if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) return "";
  return `${year}-${pad(month)}-${pad(day)}`;
}

// 2026-12-25 の形で、しかも実在する日か（2026-02-30・2026-13-01 は false）。AI が直した日付を使う前に確かめる（独立レビュー GR-002）
export function isRealIsoDate(iso) {
  const m = String(iso ?? "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return Boolean(m) && toIso(Number(m[1]), Number(m[2]), Number(m[3])) === iso;
}

// 期限まで何日か（#21: 一覧に「あと 28 日」「12 日過ぎています」を添えるため）
// 返り値: 今日なら 0、明日なら 1、過ぎていればマイナス。読めない・実在しない日付は null
// today は日本の今日（年月日だけ）。iso は 2026-12-25 の形
export function daysUntil(iso, today = tokyoToday()) {
  if (!isRealIsoDate(iso)) return null;
  const [y, m, d] = iso.split("-").map(Number);
  const target = Date.UTC(y, m - 1, d);
  const base = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  return Math.round((target - base) / 86400000);
}
