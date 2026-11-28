// 作品の JSON の読み取り係（練習 03 の scoring.js の parseJsonAnswer をそのまま分けた）
// 何をする: AI が返した文字を JSON として読む。端末側の AI は ```json … ``` の囲みや前後の説明文を
//           付けることがあるので、まずそのまま読み、だめなら最初の { から括弧の深さを数えて、対になる } までを取り出す
// いつ動く: 端末の AI が名前を挙げた時と、クラウドの AI が書類の中身を返した時。AI は使わない

export function parseJsonAnswer(text) {
  const trimmed = String(text ?? "").trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const body = fenced ? fenced[1].trim() : trimmed;
  try {
    return asObject(JSON.parse(body));
  } catch {
    // 下で取り出し直す
  }
  const start = body.indexOf("{");
  if (start === -1) throw new Error("JSON が見つかりません");
  let depth = 0;
  let inString = false;
  for (let i = start; i < body.length; i++) {
    const c = body[i];
    if (inString) {
      if (c === "\\") i++;
      else if (c === '"') inString = false;
    } else if (c === '"') inString = true;
    else if (c === "{") depth++;
    else if (c === "}" && --depth === 0) return asObject(JSON.parse(body.slice(start, i + 1)));
  }
  throw new Error("JSON の終わりが見つかりません");
}

// 答えが { … } の形でなければ読めなかった扱いにする
function asObject(value) {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error("答えが { … } の形ではありません");
  }
  return value;
}
