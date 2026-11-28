// Vite の設定（作品）
// 何をする: 公開用のビルド（npm run build）の時だけ、ページが通信してよい先を決める設定（CSP）を index.html に入れる
// なぜ: 写真と伏せる前の文字を端末の外へ出さない約束を、コードだけでなくブラウザの仕組みでも守らせるため（独立レビュー 中-2）
//   - script-src: 自分のサイト・reCAPTCHA（App Check）だけ。wasm は文字読み取りの本体に要る
//   - connect-src: 自分のサイト・Google の API（AI Logic・App Check）・reCAPTCHA だけ
// 手元の npm run dev では入れない（Vite の作り直しの仕組みが別の通信を使うため）
// 番号は 5173 に固定する（#21）: App Check のデバッグトークン（合言葉）はブラウザがページの住所
//   （http://localhost:5173）ごとに覚えるので、別の番号で開くと登録していない新しい合言葉になり、門番（図の ⑥）に断られる。
//   5173 がふさがっている時は、黙って 5174 へ移らずに止まって知らせる（strictPort）
import { defineConfig } from "vite";

const CSP = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval' https://www.google.com/recaptcha/ https://www.gstatic.com/recaptcha/",
  "worker-src 'self'",
  "connect-src 'self' https://firebasevertexai.googleapis.com https://content-firebaseappcheck.googleapis.com https://firebaseinstallations.googleapis.com https://www.google.com/recaptcha/",
  "frame-src https://www.google.com/recaptcha/ https://recaptcha.google.com/recaptcha/",
  "img-src 'self' blob: data:",
  "style-src 'self' 'unsafe-inline'",
  "object-src 'none'",
  "base-uri 'self'",
].join("; ");

export default defineConfig({
  server: { port: 5173, strictPort: true },
  // 公開用のビルドを手元で確かめる npm run preview も同じ番号にする（dev を止めてから使う・独立レビュー GR-005）
  preview: { port: 5173, strictPort: true },
  plugins: [
    {
      name: "csp-on-build",
      apply: "build",
      transformIndexHtml: () => [{ tag: "meta", attrs: { "http-equiv": "Content-Security-Policy", content: CSP }, injectTo: "head-prepend" }],
    },
  ],
});
