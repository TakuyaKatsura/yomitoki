// 作品の文字の整え係（図の ③ の後始末。練習 03 の redact.js から分けた）
// 何をする: 文字読み取り（Tesseract.js）が返した日本語の文字の、余計な空白と読み違えやすい「-」をそろえる
// いつ動く: ocr.js が文字を起こした直後と、redact.js が端末の AI の挙げた物を本文と同じ形にそろえる時。AI は使わない
// 分けた理由: Tesseract.js を読み込まずに試験（npm test）で確かめられるように

// Tesseract は日本語の文字の間に空白を入れて返すので、片側が日本語の文字の空白を消す
// 数字どうしの間の空白は残す（「090 1234 5678」を 1 つの数字につなげて、電話の形に当たらなくならないように）
export function tidyJapanese(text) {
  const jp = "\\u3000-\\u30ff\\u3400-\\u9fff\\uff00-\\uffef";
  return normalizeDashes(toHalfWidthDigits(String(text ?? "")))
    .replace(new RegExp(`([${jp}])[ \\t]+(?=[${jp}0-9])`, "g"), "$1")
    .replace(new RegExp(`([0-9])[ \\t]+(?=[${jp}])`, "g"), "$1");
}

// 文字読み取りは数字の間の「-」を「一」「—」などに読み違えやすいので、数字の間なら「-」にそろえる
export function normalizeDashes(text) {
  return String(text ?? "").replace(/(\d)\s*[—–―‐－ー一\-]\s*(?=\d)/g, "$1-");
}

// 全角の数字を半角にする（「１丁目２－３」も決まった形の検索に当たるように）
export function toHalfWidthDigits(text) {
  return String(text ?? "").replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0));
}
