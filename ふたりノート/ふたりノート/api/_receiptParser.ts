import { GoogleGenAI } from '@google/genai';

export const FALLBACK_RECEIPT_MODELS = [
  'gemini-3.5-flash-lite',
  'gemini-helium',
  'gemini-2.5-flash',
] as const;

export const PER_MODEL_TIMEOUT_MS = 10_000;
export const REQUEST_TIMEOUT_MS = 24_000;
export const MAX_DECODED_BYTES = 5 * 1024 * 1024;
export const MAX_JSON_BODY_BYTES = 8 * 1024 * 1024;

export const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
]);

export interface ReceiptParseResult {
  status: number;
  body: Record<string, unknown>;
}

interface ParsedReceiptResponse {
  readable?: boolean;
  date?: string | null;
  amount?: number | null;
  title?: string | null;
  suggestedNote?: string | null;
}

interface ModelAttemptLog {
  model: string;
  elapsedMs: number;
  status: number;
  errorType: string;
  message: string;
}

export function getReceiptModelCandidates(): string[] {
  const override = process.env.GEMINI_RECEIPT_MODEL?.trim();
  const candidates = [override, ...FALLBACK_RECEIPT_MODELS].filter(
    (name): name is string => Boolean(name),
  );
  return Array.from(new Set(candidates));
}

function isModelUnavailableError(status: number, upperMessage: string): boolean {
  if (status === 404) return true;
  return (
    upperMessage.includes('NOT_FOUND') ||
    upperMessage.includes('MODEL_NOT_FOUND') ||
    upperMessage.includes('NO LONGER AVAILABLE') ||
    upperMessage.includes('IS NOT SUPPORTED') ||
    upperMessage.includes('UNSUPPORTED MODEL') ||
    upperMessage.includes('UNKNOWN MODEL') ||
    upperMessage.includes('INVALID MODEL') ||
    upperMessage.includes('NOT AVAILABLE') ||
    upperMessage.includes('DEPRECATED')
  );
}

function getThinkingLevelForModel(model: string): 'minimal' | 'low' | null {
  if (model === 'gemini-3.5-flash-lite' || model === 'gemini-helium') {
    return 'minimal';
  }
  if (model.startsWith('gemini-4-')) {
    return 'low';
  }
  return null;
}

function estimateBase64Bytes(base64: string): number {
  const padding = base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0;
  return Math.max(0, Math.floor((base64.length * 3) / 4) - padding);
}

function sanitizeDate(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  const match = trimmed.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 2000 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }
  const mm = String(month).padStart(2, '0');
  const dd = String(day).padStart(2, '0');
  return `${year}-${mm}-${dd}`;
}

function extractJsonText(raw: string): string {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  if (fenced?.[1]) {
    return fenced[1].trim();
  }
  const start = trimmed.indexOf('{');
  const end = trimmed.lastIndexOf('}');
  if (start !== -1 && end > start) {
    return trimmed.slice(start, end + 1);
  }
  return trimmed;
}

function extractOutputText(interaction: {
  output_text?: string;
  steps?: Array<{ type?: string; content?: Array<{ type?: string; text?: string }> }>;
}): string | undefined {
  if (typeof interaction.output_text === 'string' && interaction.output_text.trim()) {
    return interaction.output_text.trim();
  }
  if (!Array.isArray(interaction.steps)) return undefined;
  const texts: string[] = [];
  for (const step of interaction.steps) {
    if (step?.type === 'model_output' && Array.isArray(step.content)) {
      for (const part of step.content) {
        if (part?.type === 'text' && typeof part.text === 'string') {
          texts.push(part.text);
        }
      }
    }
  }
  const joined = texts.join('\n').trim();
  return joined || undefined;
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      const err = new Error('REQUEST_TIMEOUT');
      err.name = 'TimeoutError';
      reject(err);
    }, timeoutMs);
  });
  try {
    return await Promise.race([promise, timeoutPromise]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function parseReceiptRequest(rawBody: unknown): Promise<ReceiptParseResult> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    console.error('[receipt/parse] Missing GEMINI_API_KEY');
    return {
      status: 503,
      body: {
        code: 'MISSING_KEY',
        error: 'AI読み取りのAPIキーが未設定です。管理画面で GEMINI_API_KEY を設定するか、手入力で記録してください。',
      },
    };
  }

  if (!rawBody || typeof rawBody !== 'object') {
    return {
      status: 400,
      body: {
        code: 'INVALID_REQUEST',
        error: '送信データの形式が正しくありません。もう一度お試しください。',
      },
    };
  }

  const body = rawBody as { imageBase64?: unknown; mimeType?: unknown };
  if (typeof body.imageBase64 !== 'string' || !body.imageBase64.trim()) {
    return {
      status: 400,
      body: {
        code: 'INVALID_IMAGE',
        error: '画像データが空です。もう一度撮影または選択してください。',
      },
    };
  }

  let rawData = body.imageBase64.trim();
  let mimeType = typeof body.mimeType === 'string' ? body.mimeType.trim().toLowerCase() : '';

  const dataUrlMatch = rawData.match(/^data:([^;]+);base64,(.+)$/s);
  if (dataUrlMatch) {
    if (!mimeType) {
      mimeType = dataUrlMatch[1].trim().toLowerCase();
    }
    rawData = dataUrlMatch[2].replace(/\s+/g, '');
  } else {
    rawData = rawData.replace(/\s+/g, '');
  }

  if (!ALLOWED_MIME_TYPES.has(mimeType)) {
    return {
      status: 415,
      body: {
        code: 'INVALID_MIME',
        error: '対応していない画像形式です（JPEG / PNG / WebP / HEIC をご利用ください）。',
      },
    };
  }

  if (!/^[A-Za-z0-9+/=]+$/.test(rawData)) {
    return {
      status: 400,
      body: {
        code: 'INVALID_IMAGE',
        error: '画像データを正しく読み込めませんでした。別の画像をお試しください。',
      },
    };
  }

  const decodedSize = estimateBase64Bytes(rawData);
  if (decodedSize === 0 || decodedSize > MAX_DECODED_BYTES) {
    return {
      status: 413,
      body: {
        code: 'PAYLOAD_TOO_LARGE',
        error: '画像容量が上限（5MB）を超えています。別の画像を選ぶか、手入力でお試しください。',
      },
    };
  }

  const candidateModels = getReceiptModelCandidates();
  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });

  const overallStart = Date.now();
  const deadline = overallStart + REQUEST_TIMEOUT_MS;
  const attemptLogs: ModelAttemptLog[] = [];
  let sawTimeout = false;

  for (let i = 0; i < candidateModels.length; i++) {
    const model = candidateModels[i];
    const remainingTotalMs = deadline - Date.now();
    if (remainingTotalMs <= 500) {
      console.error('[receipt/parse] Overall deadline exhausted', {
        attemptedModels: attemptLogs.map((a) => a.model),
        attempts: attemptLogs,
        totalElapsedMs: Date.now() - overallStart,
      });
      return {
        status: 504,
        body: {
          code: 'TIMEOUT',
          attemptedModels: attemptLogs.map((a) => a.model),
          error: '読み取りがタイムアウトしました。通信環境を確認のうえ再試行してください。',
        },
      };
    }

    const attemptTimeoutMs = Math.min(PER_MODEL_TIMEOUT_MS, remainingTotalMs);
    const thinkingLevel = getThinkingLevelForModel(model);
    const attemptStart = Date.now();
    const hasNext = i < candidateModels.length - 1;

    try {
      const interaction = await withTimeout(
        ai.interactions.create({
          model,
          system_instruction:
            'あなたは日本のレシート・領収書の読み取りアシスタントです。画像から支払日、合計金額（税込・円・整数）、店名または用途、短い補足メモを抽出してください。レシートではない・判別不能な場合は readable を false にし、推測で架空の金額を作らないでください。',
          input: [
            {
              type: 'image',
              mime_type: mimeType,
              data: rawData,
            },
            {
              type: 'text',
              text:
                'JSONで返してください:\n' +
                '- readable: 金額または店名が判別できるなら true\n' +
                '- date: 支払日(YYYY-MM-DD) or null\n' +
                '- amount: 税込合計金額(整数・円) or null\n' +
                '- title: 店名/用途(30文字以内) or null\n' +
                '- suggestedNote: 短い品目メモ(40文字以内) or null',
            },
          ],
          ...(thinkingLevel ? { generation_config: { thinking_level: thinkingLevel } } : {}),
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: {
              type: 'object',
              properties: {
                readable: { type: 'boolean' },
                date: { type: ['string', 'null'] },
                amount: { type: ['integer', 'null'] },
                title: { type: ['string', 'null'] },
                suggestedNote: { type: ['string', 'null'] },
              },
              required: ['readable', 'date', 'amount', 'title', 'suggestedNote'],
            },
          },
          store: false,
        }),
        attemptTimeoutMs,
      );

      const elapsedMs = Date.now() - attemptStart;
      const rawText = extractOutputText(interaction as {
        output_text?: string;
        steps?: Array<{ type?: string; content?: Array<{ type?: string; text?: string }> }>;
      });

      if (!rawText) {
        console.warn('[receipt/parse] Empty model output', { model, elapsedMs });
        return {
          status: 422,
          body: {
            code: 'UNREADABLE',
            model,
            error: 'レシートの内容を読み取れませんでした。明るい場所で撮り直すか、手入力してください。',
          },
        };
      }

      let parsed: ParsedReceiptResponse;
      try {
        parsed = JSON.parse(extractJsonText(rawText)) as ParsedReceiptResponse;
      } catch {
        console.warn('[receipt/parse] Failed to parse model JSON output', { model, elapsedMs });
        return {
          status: 422,
          body: {
            code: 'UNREADABLE',
            model,
            error: '読み取り結果をうまく解釈できませんでした。再試行するか、手入力で記録してください。',
          },
        };
      }

      const cleanAmount =
        typeof parsed.amount === 'number' && Number.isFinite(parsed.amount) && parsed.amount > 0
          ? Math.round(parsed.amount)
          : null;
      const cleanTitle =
        typeof parsed.title === 'string' && parsed.title.trim() ? parsed.title.trim().slice(0, 40) : null;
      const cleanDate = sanitizeDate(parsed.date);
      const cleanNote =
        typeof parsed.suggestedNote === 'string' && parsed.suggestedNote.trim()
          ? parsed.suggestedNote.trim().slice(0, 60)
          : null;

      if (!parsed.readable && !cleanAmount && !cleanTitle) {
        console.info('[receipt/parse] Unreadable image', { model, elapsedMs });
        return {
          status: 422,
          body: {
            code: 'UNREADABLE',
            model,
            error: '文字が読み取りにくい画像でした。撮り直すか、このまま手入力してください。',
          },
        };
      }

      console.info('[receipt/parse] Success', {
        model,
        elapsedMs,
        totalElapsedMs: Date.now() - overallStart,
        hasAmount: cleanAmount !== null,
        hasDate: cleanDate !== null,
        hasTitle: cleanTitle !== null,
      });

      return {
        status: 200,
        body: {
          date: cleanDate,
          amount: cleanAmount,
          title: cleanTitle,
          suggestedNote: cleanNote,
        },
      };
    } catch (error) {
      const elapsedMs = Date.now() - attemptStart;
      const err = error as Error & { status?: number; code?: string | number };
      const message = err?.message ?? String(error);

      if (err?.name === 'TimeoutError' || message === 'REQUEST_TIMEOUT') {
        sawTimeout = true;
        attemptLogs.push({ model, elapsedMs, status: 504, errorType: 'TIMEOUT', message });
        console.warn('[receipt/parse] Model attempt timed out', {
          model,
          elapsedMs,
          attemptTimeoutMs,
          nextModel: hasNext ? candidateModels[i + 1] : null,
        });
        if (hasNext && deadline - Date.now() > 1_000) {
          continue;
        }
        return {
          status: 504,
          body: {
            code: 'TIMEOUT',
            attemptedModels: attemptLogs.map((a) => a.model),
            error: '読み取りがタイムアウトしました。通信環境を確認のうえ再試行してください。',
          },
        };
      }

      const status = typeof err?.status === 'number' ? err.status : 0;
      const upperMsg = message.toUpperCase();

      if (
        status === 401 ||
        status === 403 ||
        upperMsg.includes('API_KEY_INVALID') ||
        upperMsg.includes('PERMISSION_DENIED') ||
        upperMsg.includes('UNAUTHENTICATED')
      ) {
        attemptLogs.push({ model, elapsedMs, status, errorType: 'AUTH_ERROR', message });
        console.error('[receipt/parse] Auth error', { model, elapsedMs, status, message });
        return {
          status: 503,
          body: {
            code: 'AUTH_ERROR',
            model,
            error: 'APIキーの設定または権限に問題があります。GEMINI_API_KEY を確認するか、手入力してください。',
          },
        };
      }

      if (status === 429 || upperMsg.includes('RESOURCE_EXHAUSTED')) {
        attemptLogs.push({ model, elapsedMs, status, errorType: 'RATE_LIMIT', message });
        console.error('[receipt/parse] Rate limit error', { model, elapsedMs, status, message });
        return {
          status: 429,
          body: {
            code: 'RATE_LIMIT',
            model,
            error: '読み取りが混み合っているか利用上限に達しました。少し待って再試行してください。',
          },
        };
      }

      if (isModelUnavailableError(status, upperMsg)) {
        attemptLogs.push({ model, elapsedMs, status, errorType: 'MODEL_UNAVAILABLE', message });
        console.warn('[receipt/parse] Model unavailable, trying fallback', {
          model,
          elapsedMs,
          status,
          nextModel: hasNext ? candidateModels[i + 1] : null,
          message,
        });
        if (hasNext) {
          continue;
        }
        break;
      }

      attemptLogs.push({ model, elapsedMs, status, errorType: 'API_ERROR', message });
      console.error('[receipt/parse] Upstream error', {
        model,
        elapsedMs,
        status,
        message,
        attemptedModels: attemptLogs.map((a) => a.model),
      });
      return {
        status: 502,
        body: {
          code: 'API_ERROR',
          model,
          attemptedModels: attemptLogs.map((a) => a.model),
          error: `読み取りに失敗しました（モデル: ${model}）。再試行するか、手入力で記録してください。`,
        },
      };
    }
  }

  const attemptedModels = attemptLogs.map((a) => a.model);
  console.error('[receipt/parse] All candidate models failed', {
    attemptedModels,
    attempts: attemptLogs,
    totalElapsedMs: Date.now() - overallStart,
  });

  if (sawTimeout) {
    return {
      status: 504,
      body: {
        code: 'TIMEOUT',
        attemptedModels,
        error: '読み取りがタイムアウトしました。通信環境を確認のうえ再試行してください。',
      },
    };
  }

  return {
    status: 502,
    body: {
      code: 'MODEL_NOT_FOUND',
      attemptedModels,
      error: `利用可能なAIモデルが見つかりませんでした（試行: ${attemptedModels.join(' → ')}）。設定を確認するか、手入力してください。`,
    },
  };
}
