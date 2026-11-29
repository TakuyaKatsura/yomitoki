# Yomitoki — Japanese letters, explained

**Names and addresses are hidden on your computer by Gemini Nano. Only the masked text goes to the cloud to be read.**

Yomitoki is a web app for people who receive official letters in Japanese (tax notices, health check-up invitations, building notices, school forms) and can't easily read them. Add a photo of a letter and it tells you **what the letter is, when it's due and what to do** — in English (or Japanese).

It was built for the [#BuildHybridAI 2026 hackathon](https://firebasehybridaihackathon.devpost.com/) with **Firebase AI Logic hybrid inference**.

- **Live demo:** https://yomitoki-app.web.app (desktop Chrome with built-in AI — see [Try it](#try-it))
- **Video:** https://youtu.be/Jc2tL27_5ys
- **License:** [Apache License 2.0](LICENSE)

## How it uses hybrid inference

One letter, two models, split by what the data is:

| Step | Where it runs | Firebase AI Logic mode | Why |
|---|---|---|---|
| Turn the photo into text | In the browser (Tesseract.js) | — | The photo never leaves the device |
| Find personal names and addresses in the raw text | **Gemini Nano in Chrome** | `ONLY_ON_DEVICE` | The raw text contains real names and addresses |
| Replace them with tags like `[名前]` (name) / `[住所]` (address) | Code in the browser | — | Exact, repeatable |
| You check the masked text, edit it if needed, and press send | You | — | Nothing leaves the device before this |
| Read the masked text: type, sender, deadline, amount, to-dos | **Gemini in the cloud** (`gemini-3.5-flash-lite`) | `ONLY_IN_CLOUD` | Needs accuracy; personal data is already gone |
| Convert the Japanese era date (令和8年12月25日 → 2026-12-25) | Code in the browser | — | Models are weak at exact dates (if code can't read the date, the model's date is shown with a "please check the letter" flag) |

`PREFER_ON_DEVICE` is deliberately **not** used: an automatic fallback could send a name to the cloud without the user knowing.

### Guard against silent cloud fallback

If the browser has no `LanguageModel` API, the SDK sends an `ONLY_ON_DEVICE` request to the cloud instead of failing. Yomitoki checks three times and stops if anything looks wrong (`src/device-ai.js`):

1. When the page opens — no built-in AI, no app (it shows setup steps instead).
2. When the on-device model is created — the on-device adapter must exist.
3. After every answer — `inferenceSource` must be `ON_DEVICE`.

The production build also ships a Content Security Policy (`vite.config.js`) that only allows connections to the app itself and the Google APIs used by AI Logic and App Check. The OCR engine and Japanese language data are served from the app's own site (`scripts/copy-ocr-assets.mjs`), not a third-party CDN. **Firebase App Check** (reCAPTCHA Enterprise) protects the AI Logic backend (`src/firebase.js`).

## Try it

No login, no cost.

1. Use **desktop Chrome** (Windows, macOS or Linux), version 139 or newer.
2. Turn on Chrome's built-in AI: open `chrome://flags`, search for **"Prompt API"**, set it to **Enabled**, and relaunch Chrome.
3. Open `chrome://on-device-internals` and check that the model is ready (the first download can take a few minutes).
4. Open https://yomitoki-app.web.app and pick one of the five **sample letters** (all fictional). You can also drop your own JPEG/PNG — see the note below.
5. Check the masked text, then press **"Send the masked text to the cloud"**.

If the built-in AI is not available (for example on a phone), the app stops **by design** and shows these steps with a "Check again" button. The video shows the full flow.

**Please try the hosted demo with the sample letters, not real ones.** The demo runs on the free tier of the Gemini Developer API. On the free tier, Google may use the text it receives to improve its products, and people may read it ([Gemini API Additional Terms](https://ai.google.dev/gemini-api/terms)). Yomitoki only sends masked text, but masking can miss something.

## Known limitations

- **OCR can misread small digits.** For example 「12月10日」 may become 「12月1日」. The cloud can only explain the text it receives, so compare the masked text with the photo and fix it with **"Edit text"** before sending.
- **Names without 様 depend on Gemini Nano.** A name followed by 様 is also caught by a fixed pattern in code; any other name is hidden only if Gemini Nano recognizes it. That is why the masked text is always shown before sending.
- **Desktop Chrome with built-in AI is required.** Without it the app stops instead of sending unmasked text anywhere.
- **The hosted demo is a hackathon demo on the Gemini API free tier.** A version for real letters would move to the paid tier: there, Google does not use the text to improve its products, and it is what Google's terms require for users in the EEA, Switzerland and the UK.

## Run it yourself

Requirements: Node.js 22 or newer, desktop Chrome with built-in AI (see above), and a Firebase project with **AI Logic** (Gemini Developer API) and **App Check** enabled.

```bash
npm ci
cp .env.example .env.local   # fill in your Firebase web app config
npm run dev                  # http://localhost:5173
```

PowerShell: use `Copy-Item .env.example .env.local` instead of `cp`.

- In development the app uses an **App Check debug token**. The first run prints it in the browser console; register it in the Firebase console (App Check → Apps → Manage debug tokens). Never commit it.
- Tests for the parts that don't need a model (masking, date conversion, JSON parsing): `npm test`
- Production build and deploy to Firebase Hosting. Put `VITE_RECAPTCHA_ENTERPRISE_SITE_KEY` in `.env.local` (the build stops if a value is missing or if `VITE_FIREBASE_PROJECT_ID` is not the project you deploy to). `firebase.json` deploys to the hosting target `app`; point it at your own project and site once:

```bash
npx firebase-tools login
npx firebase-tools use <your-project-id> --alias default
npx firebase-tools target:apply hosting app <your-site-name>
npx firebase-tools deploy --only hosting   # runs npm run build:release first
```

## Code map

| File | What it does |
|---|---|
| `index.html`, `src/main.js`, `src/style.css`, `src/i18n.js` | Screens and the flow; English by default, Japanese switch |
| `src/device-ai.js` | Checks for built-in AI; asks Gemini Nano (`ONLY_ON_DEVICE`) for names and addresses |
| `src/ocr.js`, `src/text-tidy.js` | Photo → text in the browser (Tesseract.js) |
| `src/redact.js` | Replaces names, addresses, phone numbers and postal codes with tags and counts them |
| `src/firebase.js` | Firebase, App Check and the AI Logic entry point |
| `src/cloud-reader.js` | Sends only the masked text to Gemini (`ONLY_IN_CLOUD`); retry and timeout |
| `src/dates.js` | Japanese era dates → ISO dates |
| `src/parse-json.js` | Reads the model's JSON answer |
| `public/samples/` | Five fictional sample letters |
| `test/pure.test.js` | Unit tests |

Code comments are written in Japanese (the author's working language).

## Privacy

- The photo and the unmasked text never leave the device.
- Nothing is stored: there is no database and no login. Close the page and everything is gone.
- The masked text is sent to the Gemini Developer API through Firebase AI Logic only after you press send. All sample letters and the people in them are fictional.
- The hosted demo uses the free tier, so please use the sample letters there (see [Try it](#try-it)).

## License

[Apache License 2.0](LICENSE). Third-party packages keep their own licenses: Tesseract.js and tesseract.js-core (Apache 2.0), @tesseract.js-data/jpn (MIT), Firebase JS SDK (Apache 2.0).
