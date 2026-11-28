// 作品の個人情報を伏せる係（図の ④ のうち「置き換え」の所。練習 03 の redact.js を作品用に組み直した）
// 何をする: 名前・住所・電話・郵便番号を見つけて [名前] などに置き換え、種類ごとの件数を返す
//           見つけるのは「決まった形の検索」と「端末の AI（Gemini Nano）が挙げた名前・住所」の 2 つ。
//           置き換えはコードがする（AI に文章を書き直させると、日付の数字まで変えてしまうため＝11/24〜25 の実験）
// いつ動く: main.js が、端末の AI に名前・住所を挙げてもらった後、クラウドへ送る前に必ず通す
// 🔴 見つけた中身（本物の名前など）は返り値の件数にだけ数え、画面にもログにも出さない（D-009）
import { tidyJapanese } from "./text-tidy.js";

// 置き換えの札。画面ではこの札を色付きで見せ、種類ごとの件数を出す
export const LABELS = { name: "[名前]", address: "[住所]", phone: "[電話]", postal: "[郵便番号]" };
// 札の中の言葉（AI がこれを「名前」として挙げても使わない。札を壊さないように）
const LABEL_WORDS = new Set(["名前", "住所", "電話", "郵便番号"]);

// ここから: 決まった形で見つける物（書類の書き方の決まりごとを使う）
// 電話番号を郵便番号より先に探す（電話の後ろ半分を郵便番号と取り違えないように）
const SEP = "[\\s\\-‐－ー()（）]*";
const PATTERNS = [
  // 電話番号（000-000-0000 の形）
  { kind: "phone", re: /\d{2,4}[-‐－ー]\d{2,4}[-‐－ー]\d{3,4}/g },
  // 電話番号（0 で始まり、空白・かっこで区切るか区切り無しで 10〜11 桁: 090 1234 5678・03(1234)5678・09012345678）
  { kind: "phone", re: new RegExp(`(?<!\\d)0\\d{1,4}${SEP}\\d{1,4}${SEP}\\d{3,4}(?!\\d)`, "g"), digits: [10, 11] },
  // 郵便番号（〒123-4567）
  { kind: "postal", re: /〒?\s*\d{3}[-‐－ー]\d{4}/g },
  // 郵便番号（〒1600023 のように線の無い 7 桁。〒 が付いている時だけ＝Codex の指摘）
  { kind: "postal", re: /〒\s*\d{7}(?!\d)/g },
  // 住所（〇〇市・町・丁目・番地を含むひと続き）
  { kind: "address", re: /[^\s、。]{0,8}[都道府県市区町村][^\s、。]{0,12}?\d+丁目[\d\-‐－ー番号の]*/g },
];

// 「〇〇 様」の〇〇（様式・様子・様相・様態は「様」でも敬称ではないので除く＝Codex の指摘）。姓と名の間に空白が 1 つ入っていても 1 人の名前として扱う（「見本 花子 様」）
// 名前に使える文字は漢字・ひらがな・カタカナだけ。「様」は外す（「お客様各位 保護者様」を 1 つの名前として食べないように）
const NAME_CHARS = "[[\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}ー]--[様]]";
const HONORIFIC = new RegExp(`(${NAME_CHARS}{1,6}[ 　]?${NAME_CHARS}{1,6})\\s*様(?![子式相態])`, "gv");
// 名前ではない「〇〇様」（皆様・同様・仕様・模様・各様・多様・お客様・保護者様・患者様・お子様・ご家族様）
const NOT_NAME_BEFORE_SAMA = /([皆同仕模各多]|お客|保護者|患者|お子|ご家族|利用者|組合員|担当者|本人)$/u;
// 「市長 〇〇」「校長 〇〇」の〇〇。「担当」は後ろに部署名が来ることが多いので入れない
// 署名の行（役職＋名前で行が終わる）だけに当てる。「園長に提出してください。」「市長選挙の…」のような
// 文の中の役職の後ろを名前として消さないように（Codex の指摘 P2）
const ROLE_NAME = new RegExp(
  `(市長|町長|村長|区長|校長|園長|課長|係長|部長|院長|理事長)[\\s　]*(${NAME_CHARS}{1,4}[ 　]?${NAME_CHARS}{1,4})(?=[ \\t　]*$)`,
  "gmv",
);

// ここから: 端末の AI が挙げた物を、置き換えに使ってよい形にそろえる
// 本文は tidyJapanese を通っているので、AI の挙げた物も同じ形にそろえてから探す
function cleanCandidate(raw) {
  return tidyJapanese(String(raw ?? "").trim())
    .replace(/[\s　]*(様|さん|殿|くん|ちゃん)$/u, "")
    .trim();
}
// 日付の形（12月4日・令和8年・2026年）なら名前ではない
const DATE_LIKE = /\d+\s*月\s*\d+\s*日|(令和|平成|昭和)\s*(\d+|元)\s*年|\d{4}\s*年/u;

// 名前として使ってよいか（日高・望月・春日のように「日・月」を含む名前は使う）
// 長さの上限は外国の人の名前（Christopher Smith・クリストファー・スミス）も入るように 40 字（Codex の指摘 P1）
export function usableName(raw) {
  const name = cleanCandidate(raw);
  if (name.length < 2 || name.length > 40) return "";
  if (name.includes("[") || name.includes("]") || LABEL_WORDS.has(name)) return "";
  if (/\d/.test(name) || DATE_LIKE.test(name)) return "";
  return name;
}

// 住所として使ってよいか（住所は数字を含むのがふつうなので数字を許す。短すぎる物・日付は使わない）
export function usableAddress(raw) {
  const address = cleanCandidate(raw);
  if (address.length < 4 || address.length > 60) return "";
  if (address.includes("[") || address.includes("]") || LABEL_WORDS.has(address)) return "";
  if (DATE_LIKE.test(address)) return "";
  return address;
}

// text の中の word を全部 label に置き換え、置き換えた数を返す
function replaceAll(state, word, label) {
  const pieces = state.text.split(word);
  if (pieces.length > 1) state.text = pieces.join(label);
  return pieces.length - 1;
}

// text の個人情報を伏せて返す。ai は端末の AI が挙げた物 { names: [...], addresses: [...] }
// 返り値: { text: 伏せた文字, counts: { name, address, phone, postal } }
export function redact(text, ai = {}) {
  const state = { text: String(text ?? "") };
  const counts = { name: 0, address: 0, phone: 0, postal: 0 };

  // ① 端末の AI が挙げた住所を先に置き換える（住所の中の数字が電話・郵便番号の形に当たって割れる前に）
  //    長い物から先に置き換える（「架空市本町1丁目2-3」を先に消し、残りの短い物だけが別に当たるように）
  const addresses = unique(ai.addresses, usableAddress);
  for (const address of addresses) counts.address += replaceAll(state, address, LABELS.address);

  // ② 端末の AI が挙げた名前。決まった形より先に、名前を丸ごと置き換える
  //    （先に「〇〇 様」の形が当たると「クリストファー・アレクサンダー・スミス」の最後だけが消えて残りが漏れるため＝Codex の指摘）
  //    文字が完全に同じ所だけ置き換える（AI が作った名前は当たらないので害が無い）
  //    姓と名の間の空白の有無は、どちらの形でも探す
  for (const name of unique(ai.names, usableName)) {
    const variants = new Set([name, name.replace(/[ 　]/g, "")]);
    for (const v of [...variants].sort((a, b) => b.length - a.length)) counts.name += replaceAll(state, v, LABELS.name);
  }
  // ③ 決まった形（端末の AI が見落とした物を拾う）
  for (const { kind, re, digits } of PATTERNS) {
    state.text = state.text.replace(re, (m) => {
      if (digits) {
        const n = m.replace(/\D/g, "").length;
        if (n < digits[0] || n > digits[1]) return m;
      }
      counts[kind]++;
      return LABELS[kind];
    });
  }
  state.text = state.text.replace(HONORIFIC, (m, name) => {
    if (NOT_NAME_BEFORE_SAMA.test(name)) return m;
    counts.name++;
    return `${LABELS.name} 様`;
  });
  state.text = state.text.replace(ROLE_NAME, (m, role) => {
    counts.name++;
    return `${role} ${LABELS.name}`;
  });

  return { text: state.text, counts };
}

// 配列をそろえて重複を除き、長い順に並べる
function unique(list, clean) {
  const out = [...new Set((Array.isArray(list) ? list : []).map(clean).filter(Boolean))];
  return out.sort((a, b) => b.length - a.length);
}

// 伏せた件数の合計（画面の「この端末で N 件伏せました」に使う）
export function totalCount(counts) {
  return Object.values(counts ?? {}).reduce((sum, n) => sum + (Number(n) || 0), 0);
}
