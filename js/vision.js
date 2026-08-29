// Claude API(画像認識)を使って写真から食品とカロリーを推定するモジュール
const API_URL = 'https://api.anthropic.com/v1/messages';
const MODEL = 'claude-opus-5';

const RESULT_SCHEMA = {
  type: 'object',
  properties: {
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          name: { type: 'string', description: '食品名(日本語)' },
          amount_description: { type: 'string', description: '推定分量(例: 茶碗1杯・約150g)' },
          kcal: { type: 'number' },
          protein_g: { type: 'number' },
          fat_g: { type: 'number' },
          carbs_g: { type: 'number' },
        },
        required: ['name', 'amount_description', 'kcal', 'protein_g', 'fat_g', 'carbs_g'],
        additionalProperties: false,
      },
    },
    note: { type: 'string', description: '推定に関する簡単な補足(日本語、1文程度)' },
  },
  required: ['items', 'note'],
  additionalProperties: false,
};

export function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result;
      const commaIdx = result.indexOf(',');
      resolve(result.slice(commaIdx + 1));
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

export class VisionError extends Error {}

export async function estimateFoodFromPhoto(apiKey, base64Data, mediaType) {
  if (!apiKey) throw new VisionError('APIキーが設定されていません');

  let res;
  try {
    res = await fetch(API_URL, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true',
      },
      body: JSON.stringify({
        model: MODEL,
        max_tokens: 2048,
        output_config: {
          effort: 'low',
          format: { type: 'json_schema', schema: RESULT_SCHEMA },
        },
        messages: [
          {
            role: 'user',
            content: [
              { type: 'image', source: { type: 'base64', media_type: mediaType, data: base64Data } },
              {
                type: 'text',
                text: 'この写真に写っている食品を特定し、写っている分量から推定されるカロリーと栄養素(たんぱく質・脂質・炭水化物)を見積もってください。複数の料理や品目が写っている場合はそれぞれを別項目にしてください。分量はあくまで写真からの目算である旨がnoteに簡潔に分かるようにしてください。',
              },
            ],
          },
        ],
      }),
    });
  } catch (e) {
    throw new VisionError('通信に失敗しました。ネットワーク接続を確認してください。');
  }

  if (!res.ok) {
    if (res.status === 401) throw new VisionError('APIキーが正しくありません。設定を確認してください。');
    if (res.status === 429) throw new VisionError('リクエストが混み合っています。しばらくしてから再試行してください。');
    let msg = `APIエラー(${res.status})`;
    try {
      const errBody = await res.json();
      if (errBody?.error?.message) msg = errBody.error.message;
    } catch {}
    throw new VisionError(msg);
  }

  const data = await res.json();
  const textBlock = data.content?.find((b) => b.type === 'text');
  if (!textBlock) throw new VisionError('応答の解析に失敗しました。');

  let parsed;
  try {
    parsed = JSON.parse(textBlock.text);
  } catch {
    throw new VisionError('応答の解析に失敗しました。');
  }
  if (!Array.isArray(parsed.items)) throw new VisionError('食品を認識できませんでした。');
  return parsed;
}
