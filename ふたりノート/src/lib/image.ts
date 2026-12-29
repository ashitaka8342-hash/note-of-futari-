import type { ParsedReceiptData } from '../types';

export interface PreparedReceiptImage {
  previewDataUrl: string;
  base64: string;
  mimeType: string;
  compressed: boolean;
  compressionFailed: boolean;
}

const MAX_SIDE_PX = 1024;
const JPEG_QUALITY = 0.65;
const RETRY_MAX_SIDE_PX = 800;
const RETRY_JPEG_QUALITY = 0.55;
// Stay comfortably under Vercel Hobby's 4.5MB request body ceiling
const TARGET_MAX_BASE64_BYTES = 2_400_000;
const CLIENT_TIMEOUT_MS = 28_000;

const ALLOWED_RAW_MIMES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
]);

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('READ_FAILED'));
      }
    };
    reader.onerror = () => reject(new Error('READ_FAILED'));
    reader.readAsDataURL(file);
  });
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('IMAGE_DECODE_FAILED'));
    img.src = src;
  });
}

function encodeCanvasJpeg(
  img: HTMLImageElement,
  maxSide: number,
  quality: number,
): { dataUrl: string; base64: string } {
  const width = img.naturalWidth || img.width;
  const height = img.naturalHeight || img.height;
  if (!width || !height) {
    throw new Error('INVALID_DIMENSIONS');
  }

  const scale = Math.min(1, maxSide / Math.max(width, height));
  const targetW = Math.max(1, Math.round(width * scale));
  const targetH = Math.max(1, Math.round(height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('NO_CANVAS_CONTEXT');
  }

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, targetW, targetH);
  ctx.drawImage(img, 0, 0, targetW, targetH);

  const dataUrl = canvas.toDataURL('image/jpeg', quality);
  const base64 = dataUrl.split(',')[1] ?? '';
  if (!base64) {
    throw new Error('ENCODE_FAILED');
  }
  return { dataUrl, base64 };
}

/**
 * Compresses the selected receipt image in-memory for faster AI parsing.
 * Never persists to localStorage. If Canvas compression fails (e.g., unsupported
 * HEIC decoding on some browsers), returns a safe fallback preserving the preview
 * so the user can proceed directly to manual entry.
 */
export async function prepareReceiptImage(file: File): Promise<PreparedReceiptImage> {
  const originalDataUrl = await readFileAsDataUrl(file);
  const originalMime = (file.type || 'image/jpeg').toLowerCase();

  try {
    const img = await loadImage(originalDataUrl);
    let encoded = encodeCanvasJpeg(img, MAX_SIDE_PX, JPEG_QUALITY);

    if (encoded.base64.length > TARGET_MAX_BASE64_BYTES) {
      encoded = encodeCanvasJpeg(img, RETRY_MAX_SIDE_PX, RETRY_JPEG_QUALITY);
    }

    return {
      previewDataUrl: encoded.dataUrl,
      base64: encoded.base64,
      mimeType: 'image/jpeg',
      compressed: true,
      compressionFailed: false,
    };
  } catch (err) {
    console.warn('[receipt/prepare] Canvas compression failed, using preview fallback', {
      fileType: originalMime,
      fileSize: file.size,
      reason: err instanceof Error ? err.message : String(err),
    });
    const fallbackBase64 = originalDataUrl.split(',')[1] ?? '';
    const safeMime = ALLOWED_RAW_MIMES.has(originalMime) ? originalMime : '';
    return {
      previewDataUrl: originalDataUrl,
      base64: fallbackBase64,
      mimeType: safeMime,
      compressed: false,
      compressionFailed: true,
    };
  }
}

export class ReceiptParseError extends Error {
  code: string;
  label: string;
  status: number;
  retryable: boolean;

  constructor(options: {
    code: string;
    label: string;
    message: string;
    status?: number;
    retryable?: boolean;
  }) {
    super(options.message);
    this.name = 'ReceiptParseError';
    this.code = options.code;
    this.label = options.label;
    this.status = options.status ?? 0;
    this.retryable = options.retryable ?? true;
  }
}

function buildError(
  status: number,
  code: string,
  serverMessage: string,
  contentType: string,
): ReceiptParseError {
  if (status === 404) {
    return new ReceiptParseError({
      code: 'NOT_FOUND',
      label: 'API未配置 (404)',
      message: '読み取りAPIが見つかりませんでした。再デプロイ状態を確認するか、手入力で記録してください。',
      status,
      retryable: false,
    });
  }
  if (status === 405) {
    return new ReceiptParseError({
      code: 'METHOD_NOT_ALLOWED',
      label: '通信エラー (405)',
      message: serverMessage || 'APIの接続設定に問題があります。手入力で記録してください。',
      status,
      retryable: false,
    });
  }
  if (status === 413 || code === 'PAYLOAD_TOO_LARGE') {
    return new ReceiptParseError({
      code: 'PAYLOAD_TOO_LARGE',
      label: 'サイズ超過 (413)',
      message: serverMessage || '画像サイズが大きすぎます。少し離れて撮り直すか、手入力してください。',
      status,
      retryable: false,
    });
  }
  if (status === 415 || code === 'INVALID_MIME') {
    return new ReceiptParseError({
      code: 'INVALID_MIME',
      label: '非対応形式 (415)',
      message: serverMessage || '非対応の画像形式です。JPEG / PNG / WebP / HEIC をご利用ください。',
      status,
      retryable: false,
    });
  }
  if (status === 422 || code === 'UNREADABLE') {
    return new ReceiptParseError({
      code: 'UNREADABLE',
      label: '読み取り不可 (422)',
      message: serverMessage || 'レシートの文字を読み取れませんでした。撮り直すか、手入力してください。',
      status,
      retryable: true,
    });
  }
  if (status === 429 || code === 'RATE_LIMIT') {
    return new ReceiptParseError({
      code: 'RATE_LIMIT',
      label: '回数制限・混雑 (429)',
      message: serverMessage || '読み取りが混み合っています。少し待ってから再試行してください。',
      status,
      retryable: true,
    });
  }
  if (status === 503 || code === 'MISSING_KEY' || code === 'AUTH_ERROR') {
    return new ReceiptParseError({
      code: code === 'AUTH_ERROR' ? 'AUTH_ERROR' : 'MISSING_KEY',
      label: code === 'AUTH_ERROR' ? 'キーエラー (503)' : '未設定 (503)',
      message:
        serverMessage ||
        'AI読み取りのAPIキー設定を確認してください。そのまま手入力でも記録できます。',
      status,
      retryable: false,
    });
  }
  if (status === 504 || code === 'TIMEOUT') {
    return new ReceiptParseError({
      code: 'TIMEOUT',
      label: 'タイムアウト (504)',
      message: serverMessage || '読み取りに時間がかかりすぎました。通信環境を確認し再試行してください。',
      status,
      retryable: true,
    });
  }
  if (code === 'MODEL_NOT_FOUND') {
    return new ReceiptParseError({
      code: 'MODEL_NOT_FOUND',
      label: `モデル未対応 (${status || 502})`,
      message: serverMessage || 'AIモデルの設定を確認するか、手入力で記録してください。',
      status,
      retryable: false,
    });
  }
  if (contentType.includes('text/html')) {
    return new ReceiptParseError({
      code: 'INVALID_RESPONSE',
      label: `応答異常 (${status || 200})`,
      message: 'APIではなくHTML画面が返されました。ルーティング設定を確認するか、手入力してください。',
      status,
      retryable: false,
    });
  }

  return new ReceiptParseError({
    code,
    label: status ? `読み取り失敗 (${status})` : '読み取り失敗',
    message: serverMessage || '読み取りに失敗しました。再試行するか、手入力で記録してください。',
    status,
    retryable: true,
  });
}

export async function parseReceiptWithAI(
  imageBase64: string,
  mimeType: string,
): Promise<ParsedReceiptData> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new ReceiptParseError({
      code: 'OFFLINE',
      label: 'オフライン',
      message: 'オフライン中です。AI読取には通信が必要です。手入力で記録を続けてください。',
      status: 0,
      retryable: true,
    });
  }

  const controller = new AbortController();
  const timeoutTimer = setTimeout(() => controller.abort(), CLIENT_TIMEOUT_MS);

  let response: Response;
  try {
    response = await fetch('/api/receipt/parse', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ imageBase64, mimeType }),
      signal: controller.signal,
    });
  } catch (err) {
    clearTimeout(timeoutTimer);
    const isAbort = err instanceof DOMException && err.name === 'AbortError';
    console.error('[receipt/parse] Fetch failed', {
      reason: isAbort ? 'CLIENT_TIMEOUT' : 'NETWORK_ERROR',
      message: err instanceof Error ? err.message : String(err),
    });
    if (isAbort) {
      throw new ReceiptParseError({
        code: 'TIMEOUT',
        label: 'タイムアウト',
        message: '通信がタイムアウトしました。電波状況を確認して再試行するか、手入力してください。',
        status: 504,
        retryable: true,
      });
    }
    throw new ReceiptParseError({
      code: 'NETWORK_ERROR',
      label: '通信エラー',
      message: '通信エラーが発生しました。電波状況を確認して再試行するか、手入力で記録してください。',
      status: 0,
      retryable: true,
    });
  } finally {
    clearTimeout(timeoutTimer);
  }

  const contentType = (response.headers.get('content-type') || '').toLowerCase();
  let payload: Record<string, unknown> = {};
  let parsedJsonOk = false;

  try {
    payload = (await response.json()) as Record<string, unknown>;
    parsedJsonOk = true;
  } catch {
    parsedJsonOk = false;
  }

  if (!response.ok || !parsedJsonOk) {
    const code = typeof payload.code === 'string' ? payload.code : `HTTP_${response.status}`;
    const serverMessage = typeof payload.error === 'string' ? payload.error : '';
    const builtError = buildError(response.status, code, serverMessage, contentType);
    const logPayload = {
      status: response.status,
      code: builtError.code,
      model: payload.model,
      attemptedModels: payload.attemptedModels,
      contentType,
      message: builtError.message,
    };
    if (response.status >= 500 || response.status === 404 || response.status === 405 || !parsedJsonOk) {
      console.error('[receipt/parse] API error', logPayload);
    } else {
      console.warn('[receipt/parse] API response', logPayload);
    }
    throw builtError;
  }

  return {
    date: typeof payload.date === 'string' ? payload.date : null,
    amount: typeof payload.amount === 'number' && Number.isFinite(payload.amount) ? payload.amount : null,
    title: typeof payload.title === 'string' ? payload.title : null,
    suggestedNote: typeof payload.suggestedNote === 'string' ? payload.suggestedNote : null,
  };
}
