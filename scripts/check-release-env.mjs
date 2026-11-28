// 公開用のビルドの前の確かめ係（#22）
// 何をする: npm run build:release（firebase deploy の前に自動で動く）の最初に、公開に要る値がそろっているかを確かめる
//   - Firebase の値（VITE_FIREBASE_*）が全部入っているか
//   - App Check の本物のサイトキー（VITE_RECAPTCHA_ENTERPRISE_SITE_KEY）が入っているか
//   - 作るページの行き先のプロジェクト（VITE_FIREBASE_PROJECT_ID）と、配る先のプロジェクト（.firebaserc）が同じか
// なぜ: サイトキーが空のまま公開すると、App Check（門番）が本物のアプリと分からず、AI の呼び出しが全部断られる。
//       ビルドは通ってしまうので、公開してから審査員の画面で初めて気付くことになる。それを公開の前に止める
// 読むもの: .env.local など（Vite と同じ読み方＝loadEnv の production）と .firebaserc。値は画面に出さない（有無だけ）
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadEnv } from "vite";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const env = loadEnv("production", root, "VITE_");

const REQUIRED = [
  "VITE_FIREBASE_API_KEY",
  "VITE_FIREBASE_AUTH_DOMAIN",
  "VITE_FIREBASE_PROJECT_ID",
  "VITE_FIREBASE_STORAGE_BUCKET",
  "VITE_FIREBASE_MESSAGING_SENDER_ID",
  "VITE_FIREBASE_APP_ID",
  "VITE_RECAPTCHA_ENTERPRISE_SITE_KEY",
];

const problems = [];
for (const name of REQUIRED) {
  const value = (env[name] ?? "").trim();
  if (!value) problems.push(`${name} is empty (add it to .env.local)`);
  else if (value === "placeholder-site-key") problems.push(`${name} still has a placeholder value (replace it in .env.local)`);
}

// ここから: 配る先のプロジェクトと、ページが話しかけるプロジェクトが同じかを見る
// Firebase CLI は predeploy の時に配る先を GCLOUD_PROJECT に入れて渡す（--project で変えた時もこちらが正しい）。
// 手で npm run build:release を打った時は無いので、.firebaserc の default を見る（独立レビュー 中-3）
let hostingProject = (process.env.GCLOUD_PROJECT ?? "").trim();
if (!hostingProject) {
  try {
    const fromRc = JSON.parse(readFileSync(join(root, ".firebaserc"), "utf8"))?.projects?.default;
    hostingProject = typeof fromRc === "string" ? fromRc.trim() : "";
  } catch {
    problems.push(".firebaserc could not be read");
  }
}
// 配る先が分からないまま通さない（Gemini の指摘 1）
if (!hostingProject) problems.push("The Hosting project is unknown (set projects.default in .firebaserc or pass --project)");
const projectId = (env.VITE_FIREBASE_PROJECT_ID ?? "").trim();
if (hostingProject && projectId && projectId !== hostingProject) {
  problems.push(`VITE_FIREBASE_PROJECT_ID does not match the Hosting project you deploy to (${hostingProject})`);
}

if (problems.length > 0) {
  console.error("Release build stopped. Fix these first:");
  for (const p of problems) console.error(`  - ${p}`);
  process.exit(1);
}
console.log(`Release settings look complete (project: ${hostingProject}).`);
