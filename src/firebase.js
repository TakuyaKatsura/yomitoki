// 作品の Firebase の準備係（図の ⑥ App Check と ⑦ Firebase AI Logic の入口）
// 何をする: Firebase を初期化し、App Check（門番）を付けてから AI Logic の窓口（ai）を作る
//           App Check を先に付けておくと、AI Logic への呼び出しに「本物のこのアプリから来た」印が自動で付く
// 読むもの: .env.local の VITE_FIREBASE_*（firebaseConfig の値）と、公開の時だけ VITE_RECAPTCHA_ENTERPRISE_SITE_KEY
// 🔴 API キーはブラウザに置いても秘密ではない（Firebase の決まり）。守りは App Check。デバッグトークンはリポに書かない
import { initializeApp } from "firebase/app";
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from "firebase/app-check";
import { getAI, GoogleAIBackend } from "firebase/ai";

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
};
const firebaseApp = initializeApp(firebaseConfig);

// ここから: App Check
// 手元の PC（npm run dev）ではデバッグトークン（合言葉）を使う。初回はブラウザのコンソールに出るので、
// Firebase コンソールの App Check に登録する（登録した名前もトークンも、公開リポには書かない）
if (import.meta.env.DEV) {
  self.FIREBASE_APPCHECK_DEBUG_TOKEN = true;
}
// 公開（#22）の時は reCAPTCHA Enterprise の本物のサイトキーを .env.local に入れてビルドする
const siteKey = import.meta.env.VITE_RECAPTCHA_ENTERPRISE_SITE_KEY || "placeholder-site-key";
if (!import.meta.env.DEV && siteKey === "placeholder-site-key") {
  console.warn("App Check のサイトキーが入っていません。公開する前に VITE_RECAPTCHA_ENTERPRISE_SITE_KEY を入れてください");
}
initializeAppCheck(firebaseApp, {
  provider: new ReCaptchaEnterpriseProvider(siteKey),
  isTokenAutoRefreshEnabled: true,
});

// ここから: AI Logic の窓口。クラウドの Gemini は Gemini Developer API（無料枠）を通る
export const ai = getAI(firebaseApp, { backend: new GoogleAIBackend() });
