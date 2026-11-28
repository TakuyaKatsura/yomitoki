// 文字読み取り（Tesseract.js）の部品を、自分のサイトから配れるように public/ocr/ へ写す道具
// 何をする: npm で入れた部品（読み取りの係・本体の wasm・日本語のデータ）を public/ocr/ に写す
// なぜ: 既定では部品を他社の配信元（cdn.jsdelivr.net）から取り込み、写真と同じ所で動かす。
//       配信元の物が書き換えられると写真を外へ送れてしまうので、自分のサイトから配る（独立レビュー 中-2）
// いつ動く: npm run dev と npm run build の前に自動で（package.json の predev・prebuild）
// 写した物は Git に入れない（app/.gitignore。npm の lockfile で版が決まっているので、毎回同じ物になる）
import { copyFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const nm = join(root, "node_modules");
const out = join(root, "public", "ocr");

// [元, 先]。本体は「LSTM だけ」の 3 種（ブラウザの対応に合わせて 1 つが選ばれる）
const FILES = [
  ["tesseract.js/dist/worker.min.js", "worker.min.js"],
  ["tesseract.js-core/tesseract-core-lstm.wasm.js", "core/tesseract-core-lstm.wasm.js"],
  ["tesseract.js-core/tesseract-core-simd-lstm.wasm.js", "core/tesseract-core-simd-lstm.wasm.js"],
  ["tesseract.js-core/tesseract-core-relaxedsimd-lstm.wasm.js", "core/tesseract-core-relaxedsimd-lstm.wasm.js"],
  ["@tesseract.js-data/jpn/4.0.0_best_int/jpn.traineddata.gz", "lang/jpn.traineddata.gz"],
];

for (const [from, to] of FILES) {
  const dest = join(out, to);
  mkdirSync(dirname(dest), { recursive: true });
  copyFileSync(join(nm, from), dest);
}
console.log(`OCR の部品を ${FILES.length} 個 public/ocr/ へ写しました`);
