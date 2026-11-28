// 作品「書類の読み解き係（Yomitoki）」の画面と流れ（図の ① 画面。D-005・D-008・D-009）
// 何をする: 読み方 D の 7 段を 1 つの流れにつなぐ
//   1 書類の写真を受け取る（①）→ 2 端末の AI があるか確かめる（②・無ければ止める）
//   → 3 端末で文字にする（③）→ 4 端末で名前・住所を伏せる（④）
//   → 5 伏せた文字と件数を見せ、送ってよいか聞く（⑤）→ 6 伏せた文字だけクラウドで読む（⑥⑦⑧）
//   → 7 日付を西暦に直して一覧を出す（⑨ → ①）
// いつ・誰が動かす: 本人が自分の PC で `npm run dev` を実行し、Chrome で開く（README）
// 🔴 写真と伏せる前の文字は、この画面の変数にだけ置く。保存しない・送らない・ログに出さない（F6）
import { STRINGS } from "./i18n.js";
import { checkDeviceAi, prepareDeviceAi, findNamesOnDevice, DeviceUnavailableError } from "./device-ai.js";
import { ocrImage, OcrError } from "./ocr.js";
import { redact, totalCount, LABELS } from "./redact.js";
import { readMaskedText, isBusyError, CloudTimeoutError, CLOUD_TIMEOUT_MS, CLOUD_MODEL } from "./cloud-reader.js";
import { parseWrittenDate, daysUntil, isRealIsoDate } from "./dates.js";

// ここから: 画面の部品
const $ = (id) => document.getElementById(id);
const el = {
  lang: $("lang"),
  flow: $("flow"),
  checking: $("checking"),
  blocked: $("blocked"),
  blockedTitle: $("blocked-title"),
  blockedReason: $("blocked-reason"),
  recheck: $("recheck"),
  app: $("app"),
  firstRun: $("first-run"),
  inputTitle: $("step-input-title"),
  drop: $("drop"),
  file: $("file"),
  samples: $("samples"),
  preview: $("preview"),
  previewImg: $("preview-img"),
  read: $("read"),
  readHint: $("read-hint"),
  messages: $("messages"),
  status: $("status"),
  error: $("error"),
  srStatus: $("sr-status"),
  srError: $("sr-error"),
  review: $("step-review"),
  reviewTitle: $("step-review-title"),
  reviewActions: $("review-actions"),
  hiddenSummary: $("hidden-summary"),
  hiddenKinds: $("hidden-kinds"),
  maskedView: $("masked-view"),
  maskedEdit: $("masked-edit"),
  edit: $("edit"),
  send: $("send"),
  cancel: $("cancel"),
  result: $("step-result"),
  resultTitle: $("step-result-title"),
  docTitle: $("result-title"),
  keyFacts: $("key-facts"),
  resultList: $("result-list"),
  privacyBadge: $("privacy-badge"),
  hybridSummary: $("hybrid-summary"),
  sentText: $("sent-text"),
  again: $("again"),
};

// 見本の書類（架空・練習 03 の写真風の 5 枚）。名前は「見本 花子」、電話は 000-… で本物ではない
const SAMPLE_FILES = ["doc1-tax", "doc2-checkup", "doc3-building", "doc4-garbage", "doc5-school"];

// 動きを減らす設定の人には、画面を滑らかに動かさない（JS で smooth を渡すと CSS の設定が効かないため）
const scrollBehavior = () => (matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth");

// ここから: 今の状態。ページを閉じれば全部消える（F6）
const state = {
  lang: "en",
  availability: null, // ② の結果（初回の案内の出し分けに使う）
  blockedReason: null, // ② で止めた理由（言葉を切り替えた時に出し直す）
  image: null, // 選んだ画像（Blob）
  imageUrl: null, // 画面に出すための一時的な URL（入れ替える時に捨てる）
  masked: null, // { text, counts } 伏せた後の文字と種類ごとの件数
  editing: false,
  answer: null, // クラウドの答え（言葉を切り替えた時に出し直す）
  sentText: "",
  busy: false,
};
const t = () => STRINGS[state.lang];

// ============================================================================
// ここから: 言葉の差し替え（F3）
// ============================================================================
function applyStrings() {
  document.documentElement.lang = state.lang;
  document.title = t().appName;
  for (const node of document.querySelectorAll("[data-i18n]")) {
    const value = t()[node.dataset.i18n];
    if (typeof value === "string") node.textContent = value;
  }
  // 読み上げ用の名前（見た目の文字が無い所）
  for (const node of document.querySelectorAll("[data-i18n-aria]")) {
    const value = t()[node.dataset.i18nAria];
    if (typeof value === "string") node.setAttribute("aria-label", value);
  }
  // 切り替えボタンの文字は「切り替え先の言葉」で書いてあるので、lang もそれに合わせる
  el.lang.lang = t().langSwitchLang;
  el.previewImg.alt = state.image ? t().previewAlt : "";
  // 見本のボタン
  el.samples.replaceChildren(
    ...SAMPLE_FILES.map((id, i) => {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = t().samples[i];
      b.addEventListener("click", () => loadSample(id));
      b.disabled = state.busy;
      return b;
    }),
  );
  el.edit.textContent = state.editing ? t().doneEditing : t().editText;
  if (state.busy && state.masked) el.send.textContent = t().sending;
  renderFirstRun();
  renderStageText();
  showReadHint(!state.image);
  if (state.blockedReason) el.blockedReason.textContent = t().blockedReason[state.blockedReason] ?? t().blockedReason.error;
  if (state.masked) renderReview();
  if (state.answer) renderResult();
}

el.lang.addEventListener("click", () => {
  state.lang = state.lang === "en" ? "ja" : "en";
  applyStrings();
});

// ============================================================================
// ここから: ② ページを開いた時に、端末の AI があるか確かめる（無ければ止める＝D-009）
// ============================================================================
// userAsked: 「Check again」を押した時だけ true（成功したら 1 の見出しへフォーカスを移す。初回の読み込みでは移さない）
async function checkAndStart(userAsked = false) {
  el.checking.hidden = false;
  el.recheck.disabled = true;
  const check = await checkDeviceAi();
  el.checking.hidden = true;
  el.recheck.disabled = false;
  if (!check.ok) {
    // 決まった形の検索だけで伏せて進めることはしない（名前の伏せ漏れで作品の芯が崩れるため）
    state.blockedReason = check.reason;
    el.blockedReason.textContent = t().blockedReason[check.reason] ?? t().blockedReason.error;
    el.blocked.hidden = false;
    // 止めたことを読み上げにも知らせる
    el.blockedTitle.focus();
    return;
  }
  state.blockedReason = null;
  el.blocked.hidden = true;
  state.availability = check.availability;
  renderFirstRun();
  el.app.hidden = false;
  // 押したボタンは隠れるので、行き先を作る（独立レビュー RR-001）
  if (userAsked) el.inputTitle.focus({ preventScroll: true });
}

// 内蔵 AI がまだ取り込まれていない時は、初回に時間がかかることを先に知らせる（F7）
function renderFirstRun() {
  const a = state.availability;
  el.firstRun.hidden = !a || a === "available";
  el.firstRun.textContent = a === "downloading" ? t().firstRunDownloading : t().firstRun;
}

el.recheck.addEventListener("click", () => checkAndStart(true));

// ============================================================================
// ここから: しくみの帯（どこで何が動いているか）。今の段に印、済んだ段に済みの印を付ける
// ============================================================================
const STAGES = ["device", "review", "cloud", "done"];
function setStage(stage) {
  const current = STAGES.indexOf(stage);
  for (const li of el.flow.querySelectorAll("li")) {
    const i = STAGES.indexOf(li.dataset.stage);
    const isActive = current >= 0 && i === current;
    li.classList.toggle("active", isActive);
    li.classList.toggle("done", current >= 0 && i < current);
    if (isActive) li.setAttribute("aria-current", "step");
    else li.removeAttribute("aria-current");
  }
  renderStageText();
}
// 「済み」は見た目の ✓ だけでなく、読み上げ用の文字でも伝える
function renderStageText() {
  for (const li of el.flow.querySelectorAll("li")) {
    li.querySelector(".stage-done").textContent = li.classList.contains("done") ? t().stageDone : "";
  }
}

// 進み具合とエラーの欄を、今のカードのボタンの近くへ動かす（押した人の目に入る所に出すため）
function placeMessages(afterNode) {
  if (el.messages.previousElementSibling !== afterNode) afterNode.after(el.messages);
}

// ============================================================================
// ここから: ① 書類の画像を受け取る（選ぶ・置く・貼り付ける・見本）
// ============================================================================
// 入力の世代番号。見本の取り込みが遅れて届いた時に、後から入れた写真を上書きしないため（独立レビュー RR-004）
let inputSeq = 0;
function setImage(blob) {
  // 読んでいる途中で画像が入れ替わると、別の書類の結果が出てしまうので受け付けない（独立レビュー 小-1）
  if (state.busy) return;
  placeMessages(el.readHint);
  if (!blob || !["image/jpeg", "image/png"].includes(blob.type)) {
    setStatus("");
    showError(t().errors.notImage);
    return;
  }
  inputSeq++;
  resetAfterInput();
  if (state.imageUrl) URL.revokeObjectURL(state.imageUrl);
  state.image = blob;
  state.imageUrl = URL.createObjectURL(blob);
  el.previewImg.src = state.imageUrl;
  el.previewImg.alt = t().previewAlt;
  el.preview.hidden = false;
  el.read.disabled = false;
  showReadHint(false);
  clearError();
  setStatus(t().imageAdded);
}

el.file.addEventListener("change", () => {
  if (el.file.files?.[0]) setImage(el.file.files[0]);
  el.file.value = ""; // 同じファイルを選び直しても動くように
});
// 置く場所は Tab で止まらない（「写真を選ぶ」と同じ操作が 2 つにならないように）。マウスで置く・貼るだけ
el.drop.addEventListener("dragover", (e) => {
  e.preventDefault();
  el.drop.classList.add("over");
});
el.drop.addEventListener("dragleave", () => el.drop.classList.remove("over"));
el.drop.addEventListener("drop", (e) => {
  e.preventDefault();
  el.drop.classList.remove("over");
  if (!state.busy && e.dataTransfer?.files?.[0]) setImage(e.dataTransfer.files[0]);
});
document.addEventListener("paste", (e) => {
  if (state.busy || el.app.hidden || e.target === el.maskedEdit) return;
  const item = [...(e.clipboardData?.items ?? [])].find((i) => i.kind === "file" && i.type.startsWith("image/"));
  if (item) setImage(item.getAsFile());
});

async function loadSample(id) {
  if (state.busy) return;
  const seq = ++inputSeq;
  try {
    const response = await fetch(`/samples/${id}.jpg`);
    if (!response.ok) throw new Error(String(response.status));
    const blob = await response.blob();
    // 取り込んでいる間に「読む」が押された・別の見本や写真が入った時は、入れ替えない
    if (!state.busy && seq === inputSeq) setImage(blob);
  } catch {
    if (seq !== inputSeq) return;
    placeMessages(el.readHint);
    showError(t().errors.sampleFailed);
  }
}

// ============================================================================
// ここから: ③④ 「この端末で読む」— 端末の AI を起こす → 文字にする → 名前を挙げる → 伏せる
// ============================================================================
// 進み具合は 10% きざみで、変わった時だけ書く（読み上げが 1% ごとに続かないように）
function progressReporter(format) {
  let last = -1;
  return (p) => {
    const step = Math.min(100, Math.floor(p * 10) * 10);
    if (step !== last) {
      last = step;
      setStatus(format(step));
    }
  };
}

el.read.addEventListener("click", async () => {
  if (!state.image || state.busy) return;
  clearError();
  placeMessages(el.readHint);
  setBusy(true);
  resetAfterInput();
  setStage("device");
  // 伏せる前の文字はこの関数の中だけに置く（画面にもログにも出さない）
  let ocrText = "";
  try {
    // ボタンを押した直後に起こす（Chrome は初回の取り込みに「押した直後」を求める）
    await prepareDeviceAi(progressReporter((p) => t().status.prepareAi(p)));
    state.availability = "available";
    renderFirstRun();
    ocrText = await ocrImage(state.image, progressReporter((p) => t().status.ocr(p)));
    if (ocrText.replace(/\s/g, "").length < 20) throw new Error("no-text");
    setStatus(t().status.findNames);
    const found = await findNamesOnDevice(ocrText);
    state.masked = redact(ocrText, found);
    setStatus("");
    renderReview();
    setStage("review");
    el.review.hidden = false;
    placeMessages(el.reviewActions);
    // 次の段の見出しへ移る（読み上げに「2. 送る中身を確かめる」が出たことを知らせる）
    el.reviewTitle.focus({ preventScroll: true });
    el.review.scrollIntoView({ behavior: scrollBehavior(), block: "start" });
  } catch (error) {
    setStatus("");
    setStage(null);
    showError(messageForLocalError(error));
  } finally {
    ocrText = "";
    setBusy(false);
  }
});

// 端末の中の失敗を、利用者向けの文にする（どれも、まだ何も送っていない）
function messageForLocalError(error) {
  if (error instanceof OcrError) {
    if (error.reason === "load-failed") return t().errors.ocrLoad;
    if (error.reason === "timeout") return t().errors.ocrTimeout;
    return t().errors.ocrFailed;
  }
  if (error?.message === "no-text") return t().errors.noText;
  // 端末の AI が途中で使えなくなった・名前を挙げられなかった時も止める（検索だけで進めない＝D-009）
  if (!(error instanceof DeviceUnavailableError)) console.error("端末で伏せる所で止めました", error?.name);
  return t().errors.deviceLost;
}

// ============================================================================
// ここから: ⑤ 送る前に見せる（伏せた文字・種類ごとの件数・直す・送る・やめる）
// ============================================================================
function renderReview() {
  const { text, counts } = state.masked;
  const total = totalCount(counts);
  el.hiddenSummary.textContent = total ? t().hiddenSummary(total) : t().hiddenNone;
  el.hiddenSummary.classList.toggle("warn", total === 0);
  // 件数の一覧は、下の文字の札の凡例も兼ねる（英語の利用者にも [名前] が何か分かるように）
  el.hiddenKinds.replaceChildren(
    ...Object.entries(counts)
      .filter(([, n]) => n > 0)
      .map(([kind, n]) => {
        const li = document.createElement("li");
        const tag = document.createElement("span");
        tag.className = "mk";
        tag.lang = "ja";
        tag.translate = false;
        tag.textContent = LABELS[kind];
        li.append(tag, ` ${t().kinds[kind]}: ${n}`);
        return li;
      }),
  );
  el.maskedView.innerHTML = highlightLabels(state.editing ? el.maskedEdit.value : text);
}

// 伏せた札（[名前] など）を色付きで見せる。文字はすべてエスケープしてから札だけ囲む
const LABEL_RE = new RegExp(Object.values(LABELS).map((l) => l.replace(/[[\]]/g, "\\$&")).join("|"), "g");
function highlightLabels(text) {
  return escapeHtml(text).replace(LABEL_RE, (m) => `<span class="mk">${m}</span>`);
}
function escapeHtml(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

// 「文字を直す」: 伏せ残しを見つけた時に、本人が消せるようにする（伏せ漏れへの守り＝D-009）
el.edit.addEventListener("click", () => {
  if (!state.masked) return;
  state.editing = !state.editing;
  if (state.editing) {
    el.maskedEdit.value = state.masked.text;
    el.maskedEdit.hidden = false;
    el.maskedView.hidden = true;
    el.maskedEdit.focus();
  } else {
    state.masked.text = el.maskedEdit.value;
    el.maskedEdit.hidden = true;
    el.maskedView.hidden = false;
    renderReview();
  }
  el.edit.textContent = state.editing ? t().doneEditing : t().editText;
});

el.cancel.addEventListener("click", () => {
  clearError();
  setStatus("");
  resetAfterInput();
  el.read.focus();
});

// ============================================================================
// ここから: ⑥⑦⑧ 「送る」を押した時だけ、伏せた文字をクラウドで読む → ⑨ 日付を直して一覧へ
// ============================================================================
el.send.addEventListener("click", async () => {
  if (!state.masked || state.busy) return;
  const text = state.editing ? el.maskedEdit.value : state.masked.text;
  clearError();
  placeMessages(el.reviewActions);
  setBusy(true);
  el.send.textContent = t().sending;
  setStage("cloud");
  setStatus(t().status.cloud);
  try {
    const json = await readMaskedText(text, state.lang, () => setStatus(t().status.retry));
    state.answer = normalizeAnswer(json);
    state.sentText = text;
    renderResult();
    setStage("done");
    el.review.hidden = true;
    el.result.hidden = false;
    // 結果の見出しへ移り、できたことを知らせる（押したボタンは隠れるので、行き先を作る）
    // 見える欄は隠れた 2 の段から 3 の段へ移す（Gemini の指摘）
    placeMessages(el.resultTitle);
    setStatus(t().resultReady);
    el.resultTitle.focus({ preventScroll: true });
    el.result.scrollIntoView({ behavior: scrollBehavior(), block: "start" });
  } catch (error) {
    setStatus("");
    // 送れなかったので「確かめる」段に戻す（伏せた文字はそのまま。もう一度押せる）
    setStage("review");
    console.error("クラウドで読めませんでした", error?.code ?? error?.name);
    if (error instanceof CloudTimeoutError) showError(t().errors.cloudTimeout(Math.round(CLOUD_TIMEOUT_MS / 1000)));
    else if (isBusyError(error)) showError(t().errors.cloudBusy);
    else if (/JSON|形/.test(String(error?.message))) showError(t().errors.badAnswer);
    else showError(t().errors.cloudFailed);
  } finally {
    el.send.textContent = t().send;
    setBusy(false);
  }
});

// クラウドの答えを画面用にそろえる。期限は「書いてあるとおり」をコードで西暦にした方を使う（⑨）
function normalizeAnswer(json) {
  const written = parseWrittenDate(json.deadlineAsWritten);
  // AI が直した日付は、形だけでなく実在する日か（2月30日でないか）も確かめる（独立レビュー GR-002）
  const byModel = isRealIsoDate(json.deadline) ? json.deadline : "";
  return {
    type: String(json.documentType ?? "other"),
    title: String(json.documentTitle ?? ""),
    sender: String(json.sender ?? ""),
    deadline: written.iso || byModel,
    deadlineByCode: Boolean(written.iso),
    // 年が書いていない期限は「今日より後で最初に来る日」と推し量ったので、そう添える（独立レビュー 中-3）
    yearGuessed: written.yearGuessed,
    deadlineAsWritten: String(json.deadlineAsWritten ?? ""),
    amount: parseAmount(json.amountYen),
    actions: Array.isArray(json.actions) ? json.actions.map(String) : [],
    cautions: Array.isArray(json.cautions) ? json.cautions.map(String) : [],
  };
}

function renderResult() {
  const a = state.answer;
  const s = t();

  // 書類の名前を一番上に、種類は小さな札で
  const typeLabel = s.docTypes[a.type] ?? s.docTypes.other;
  const pill = document.createElement("span");
  pill.className = "type-pill";
  pill.textContent = typeLabel;
  // 題名が無い時は種類を見出しにし、同じ言葉の札は付けない（独立レビュー RR-010）
  if (a.title) el.docTitle.replaceChildren(document.createTextNode(a.title), " ", pill);
  else el.docTitle.replaceChildren(document.createTextNode(typeLabel));

  // いちばん知りたい「いつまでに・いくら」を大きく
  const fact = (label, node) => {
    const box = document.createElement("div");
    box.className = "fact";
    const l = document.createElement("span");
    l.className = "fact-label";
    l.textContent = label;
    const v = document.createElement("div");
    v.className = "fact-value";
    v.append(node);
    box.append(l, v);
    return box;
  };
  el.keyFacts.replaceChildren(fact(s.fDeadline, renderDeadline(a, s)), fact(s.fAmount, document.createTextNode(a.amount ? `¥${Number(a.amount).toLocaleString("en-US")}` : s.none)));

  const rows = [];
  const add = (label, node) => {
    const dt = document.createElement("dt");
    dt.textContent = label;
    const dd = document.createElement("dd");
    dd.append(node);
    rows.push(dt, dd);
  };
  const text = (v, empty = s.none) => document.createTextNode(v || empty);
  const list = (items, ordered) => {
    if (!items.length) return text("");
    const l = document.createElement(ordered ? "ol" : "ul");
    for (const item of items) {
      const li = document.createElement("li");
      li.textContent = item;
      l.append(li);
    }
    return l;
  };
  add(s.fSender, text(a.sender, s.notFound));
  add(s.fActions, list(a.actions, true));
  add(s.fCautions, list(a.cautions, false));
  el.resultList.replaceChildren(...rows);

  const hidden = totalCount(state.masked?.counts);
  el.privacyBadge.textContent = hidden ? s.privacyBadge(hidden) : s.privacyBadgeNone;
  el.hybridSummary.textContent = s.hybridSummary(hidden, `Gemini (${CLOUD_MODEL})`);
  el.sentText.textContent = state.sentText;
}

// 期限: 西暦の日付・あと何日か・書類どおりの書き方・注記
function renderDeadline(a, s) {
  const deadline = document.createElement("span");
  if (!a.deadline) {
    deadline.textContent = s.notFound;
    return deadline;
  }
  const b = document.createElement("b");
  b.textContent = formatDate(a.deadline);
  deadline.append(b);
  // あと何日か（過ぎていれば朱・7 日以内は琥珀）。文字だけで意味が通るようにする
  const days = daysUntil(a.deadline);
  if (days !== null) {
    const due = document.createElement("span");
    due.className = days < 0 ? "due overdue" : days <= 7 ? "due soon" : "due";
    due.textContent = s.dueIn(days);
    deadline.append(" ", due);
  }
  const note = document.createElement("small");
  note.className = "fact-note";
  if (a.deadlineAsWritten) {
    // 書類どおりの日付（日本語）は翻訳させない。書類と見比べるための物なので
    const written = document.createElement("span");
    written.translate = false;
    written.lang = "ja";
    written.textContent = a.deadlineAsWritten;
    note.append(written);
  }
  if (!a.deadlineByCode) note.append(` ${s.deadlineCheck}`);
  else if (a.yearGuessed) note.append(` ${s.yearGuessed}`);
  if (note.childNodes.length) deadline.append(note);
  return deadline;
}

// 金額: 全角を半角にし、最初の数字のかたまりだけを取る（「12,000円（2回分）」が 120002 にならないように・独立レビュー 小-3）
function parseAmount(value) {
  const s = String(value ?? "").replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).replace(/[，]/g, ",");
  const m = s.match(/\d[\d,]*/);
  return m ? m[0].replace(/,/g, "") : "";
}

// 2026-12-25 → Dec 25, 2026 ／ 2026年12月25日（日付だけなので UTC で読む＝時差で前の日にならないように）
function formatDate(iso) {
  const date = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString(state.lang === "ja" ? "ja-JP" : "en-US", {
    year: "numeric",
    month: state.lang === "ja" ? "long" : "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

el.again.addEventListener("click", () => {
  resetAfterInput();
  if (state.imageUrl) URL.revokeObjectURL(state.imageUrl);
  state.image = null;
  state.imageUrl = null;
  el.previewImg.removeAttribute("src");
  el.previewImg.alt = "";
  el.preview.hidden = true;
  el.read.disabled = true;
  showReadHint(true);
  setStatus("");
  placeMessages(el.readHint);
  // 押したボタンは隠れるので、1 の見出しへ移る
  el.inputTitle.focus({ preventScroll: true });
  window.scrollTo({ top: 0, behavior: scrollBehavior() });
});

// ============================================================================
// ここから: 小さな手伝い（状態の片付け・表示）
// ============================================================================
// 画像を選び直した・やめた時に、伏せた文字と結果を捨てる
function resetAfterInput() {
  state.masked = null;
  state.answer = null;
  state.sentText = "";
  state.editing = false;
  el.maskedEdit.value = "";
  el.maskedEdit.hidden = true;
  el.maskedView.hidden = false;
  el.maskedView.textContent = "";
  el.sentText.textContent = "";
  el.review.hidden = true;
  el.result.hidden = true;
  el.edit.textContent = t().editText;
  setStage(null);
}

function setBusy(busy) {
  state.busy = busy;
  for (const b of [el.read, el.send, el.cancel, el.edit, ...el.samples.querySelectorAll("button")]) b.disabled = busy;
  if (!busy) el.read.disabled = !state.image;
  el.file.disabled = busy;
}

// 「先に写真を入れて」の案内。隠す時は aria-describedby も外す（隠しても説明として読まれ続けるため・RR-002）
function showReadHint(show) {
  el.readHint.hidden = !show;
  if (show) el.read.setAttribute("aria-describedby", "read-hint");
  else el.read.removeAttribute("aria-describedby");
}

// 見える欄と読み上げ用の欄の両方に書く
function setStatus(message) {
  el.status.textContent = message;
  el.srStatus.textContent = message;
}
function showError(message) {
  el.error.textContent = message;
  el.srError.textContent = message;
}
// 欄そのものは隠さない（role="alert" を後から出すと読み上げに知らされないことがあるため・空の間は CSS で消す）
function clearError() {
  el.error.textContent = "";
  el.srError.textContent = "";
}

applyStrings();
checkAndStart();
