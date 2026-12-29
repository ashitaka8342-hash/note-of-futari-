import type { ParsedReceiptData } from '../types';

export interface PreparedReceiptImage {
  previewDataUrl: string;
  base64: string;
  mimeType: string;
  compressed: boolean;
  compressionFailed: boolean;
}

const MAX_SIDE_PX = 1280;
const JPEG_QUALITY = 0.82;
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
    const width = img.naturalWidth || img.width;
    const height = img.naturalHeight || img.height;
    if (!width || !height) {
      throw new Error('INVALID_DIMENSIONS');
    }

    const scale = Math.min(1, MAX_SIDE_PX / Math.max(width, height));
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

    const compressedDataUrl = canvas.toDataURL('image/jpeg', JPEG_QUALITY);
    const base64 = compressedDataUrl.split(',')[1] ?? '';
    if (!base64) {
      throw new Error('ENCODE_FAILED');
    }

    return {
      previewDataUrl: compressedDataUrl,
      base64,
      mimeType: 'image/jpeg',
      compressed: true,
      compressionFailed: false,
    };
  } catch {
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

  constructor(code: string, message: string) {
    super(message);
    this.name = 'ReceiptParseError';
    this.code = code;
  }
}

export async function parseReceiptWithAI(
  imageBase64: string,
  mimeType: string,
): Promise<ParsedReceiptData> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new ReceiptParseError(
      'OFFLINE',
      'オフライン中です。AI読取には通信が必要です。手入力で記録を続けてください。',
    );
  }

  let response: Response;
  try {
    response = await fetch('/api/receipt/parse', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ imageBase64, mimeType }),
    });
  } catch {
    throw new ReceiptParseError(
      'NETWORK_ERROR',
      '通信エラーが発生しました。電波状況を確認して再試行するか、手入力で記録してください。',
    );
  }

  let payload: Record<string, unknown> = {};
  try {
    payload = (await response.json()) as Record<string, unknown>;
  } catch {
    // non-JSON error body fallback
  }

  if (!response.ok) {
    const code = typeof payload.code === 'string' ? payload.code : `HTTP_${response.status}`;
    const serverMessage = typeof payload.error === 'string' ? payload.error : '';

    if (response.status === 413 || code === 'PAYLOAD_TOO_LARGE') {
      throw new ReceiptParseError(
        'PAYLOAD_TOO_LARGE',
        serverMessage || '画像サイズが大きすぎます。別の画像を選ぶか、手入力してください。',
      );
    }
    if (response.status === 504 || code === 'TIMEOUT') {
      throw new ReceiptParseError(
        'TIMEOUT',
        serverMessage || '読み取りがタイムアウトしました。再試行してください。',
      );
    }
    if (response.status === 422 || code === 'UNREADABLE') {
      throw new ReceiptParseError(
        'UNREADABLE',
        serverMessage || 'レシートの文字を読み取れませんでした。撮り直すか、手入力してください。',
      );
    }
    if (response.status === 415 || code === 'INVALID_MIME') {
      throw new ReceiptParseError(
        'INVALID_MIME',
        serverMessage || '非対応の画像形式です。JPEG / PNG / WebP / HEIC をご利用ください。',
      );
    }

    throw new ReceiptParseError(
      code,
      serverMessage || '読み取りに失敗しました。再試行するか、手入力で記録してください。',
    );
  }

  return {
    date: typeof payload.date === 'string' ? payload.date : null,
    amount: typeof payload.amount === 'number' && Number.isFinite(payload.amount) ? payload.amount : null,
    title: typeof payload.title === 'string' ? payload.title : null,
    suggestedNote: typeof payload.suggestedNote === 'string' ? payload.suggestedNote : null,
  };
}
