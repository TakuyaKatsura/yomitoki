// 作品の文字起こし係（図の ③。練習 03 の redact.js の ocrImage を分けた）
// 何をする: 書類の画像を、ブラウザの中だけで動く文字読み取り（Tesseract.js）で文字にする
// いつ動く: main.js が「この端末で読む」を押された後、端末の AI を起こしてから呼ぶ
// 🔴 画像はどこにも送らない。読み取りの部品と日本語のデータ（約 2MB）は、他社の配信元ではなく自分のサイト（public/ocr/）から取る
//    （scripts/copy-ocr-assets.mjs が npm run dev / build の前に写す・独立レビュー 中-2）
import { createWorker } from "tesseract.js";
import { tidyJapanese } from "./text-tidy.js";

// 読み取りの係は 1 回だけ作って使い回す（日本語のデータの取り込みが重いため）
let workerPromise = null;
// 進み具合の知らせ先。係を使い回すので、呼ぶたびに差し替える
let currentProgress = () => {};
const OCR_TIMEOUT_MS = 60_000;

// onProgress には 0〜1 が届く
export async function ocrImage(blob, onProgress = () => {}) {
  currentProgress = onProgress;
  workerPromise ??= createWorker("jpn", 1, {
    workerPath: "/ocr/worker.min.js",
    corePath: "/ocr/core",
    langPath: "/ocr/lang",
    // 係を Blob にせず、自分のサイトの URL のまま動かす（CSP の worker-src を 'self' だけにできる）
    workerBlobURL: false,
    logger: (m) => {
      if (typeof m.progress === "number") currentProgress(m.progress);
    },
    // 失敗は下の try/catch で受け取るので、部品の側で別にエラーを投げさせない
    errorHandler: () => {},
  });
  let worker;
  let initTimer;
  try {
    // 準備（日本語のデータの取り込み）も 60 秒で打ち切る（止まったまま画面が固まらないように）
    worker = await Promise.race([
      workerPromise,
      new Promise((_, reject) => {
        initTimer = setTimeout(() => reject(new OcrError("timeout")), OCR_TIMEOUT_MS);
      }),
    ]);
  } catch (error) {
    // 打ち切った後に準備が終わっても、その係は使わずに片付ける
    const stale = workerPromise;
    stale?.then((w) => w.terminate()).catch(() => {});
    // 準備に失敗したら次に押した時にやり直せるように捨てる（ネットが一時的に切れた時など）
    workerPromise = null;
    if (error instanceof OcrError) throw error;
    throw new OcrError("load-failed", error?.message ?? String(error));
  } finally {
    clearTimeout(initTimer);
  }
  // 読み取りが途中で止まっても画面が固まらないように、60 秒で打ち切って係を作り直す
  let timer;
  const recognizing = worker.recognize(blob);
  // 打ち切った後に読み取りが失敗しても、受け止める人がいないエラーにならないように
  recognizing.catch(() => {});
  try {
    const { data } = await Promise.race([
      recognizing,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new OcrError("timeout")), OCR_TIMEOUT_MS);
      }),
    ]);
    return tidyJapanese(data.text);
  } catch (error) {
    workerPromise = null;
    worker.terminate().catch(() => {});
    throw error instanceof OcrError ? error : new OcrError("failed", error?.message ?? String(error));
  } finally {
    clearTimeout(timer);
  }
}

// 文字読み取りの失敗の印（main.js が案内の文を選ぶのに使う）
export class OcrError extends Error {
  constructor(reason, detail = "") {
    super(`ocr: ${reason}${detail ? ` (${detail})` : ""}`);
    this.reason = reason;
  }
}
