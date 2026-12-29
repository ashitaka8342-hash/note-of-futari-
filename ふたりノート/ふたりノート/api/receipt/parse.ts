import type { IncomingMessage, ServerResponse } from 'node:http';
import { MAX_JSON_BODY_BYTES, parseReceiptRequest } from '../_receiptParser.js';

interface VercelLikeRequest extends IncomingMessage {
  body?: unknown;
}

interface VercelLikeResponse extends ServerResponse {
  status?: (code: number) => VercelLikeResponse;
  json?: (payload: unknown) => void;
}

function sendJson(res: VercelLikeResponse, statusCode: number, payload: Record<string, unknown>) {
  if (typeof res.status === 'function' && typeof res.json === 'function') {
    const statusRes = res.status(statusCode);
    if (typeof statusRes?.json === 'function') {
      statusRes.json(payload);
      return;
    }
  }
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(payload));
}

async function readJsonBody(
  req: VercelLikeRequest,
): Promise<{ ok: true; data: unknown } | { ok: false; status: number; code: string; error: string }> {
  if (req.body !== undefined) {
    if (typeof req.body === 'string') {
      if (Buffer.byteLength(req.body, 'utf8') > MAX_JSON_BODY_BYTES) {
        return {
          ok: false,
          status: 413,
          code: 'PAYLOAD_TOO_LARGE',
          error: '画像サイズが大きすぎます。少し引きで撮影するか、別の画像をお試しください。',
        };
      }
      try {
        return { ok: true, data: JSON.parse(req.body) };
      } catch {
        return {
          ok: false,
          status: 400,
          code: 'INVALID_REQUEST',
          error: '送信データの形式が正しくありません。',
        };
      }
    }
    return { ok: true, data: req.body };
  }

  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    let total = 0;
    let settled = false;

    const finish = (
      result: { ok: true; data: unknown } | { ok: false; status: number; code: string; error: string },
    ) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };

    req.on('data', (chunk: Buffer | string) => {
      const buf = typeof chunk === 'string' ? Buffer.from(chunk) : chunk;
      total += buf.length;
      if (total > MAX_JSON_BODY_BYTES) {
        finish({
          ok: false,
          status: 413,
          code: 'PAYLOAD_TOO_LARGE',
          error: '画像サイズが大きすぎます。少し引きで撮影するか、別の画像をお試しください。',
        });
        req.destroy();
        return;
      }
      chunks.push(buf);
    });

    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) {
        finish({ ok: true, data: {} });
        return;
      }
      try {
        finish({ ok: true, data: JSON.parse(raw) });
      } catch {
        finish({
          ok: false,
          status: 400,
          code: 'INVALID_REQUEST',
          error: '送信データの形式が正しくありません。',
        });
      }
    });

    req.on('error', () => {
      finish({
        ok: false,
        status: 400,
        code: 'INVALID_REQUEST',
        error: '送信データの受信中にエラーが発生しました。',
      });
    });
  });
}

export default async function handler(req: VercelLikeRequest, res: VercelLikeResponse): Promise<void> {
  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.setHeader('Allow', 'POST, OPTIONS');
    res.end();
    return;
  }

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST, OPTIONS');
    sendJson(res, 405, {
      code: 'METHOD_NOT_ALLOWED',
      error: 'このAPIはPOSTリクエストのみ対応しています。',
    });
    return;
  }

  const bodyResult = await readJsonBody(req);
  if (!bodyResult.ok) {
    sendJson(res, bodyResult.status, {
      code: bodyResult.code,
      error: bodyResult.error,
    });
    return;
  }

  const result = await parseReceiptRequest(bodyResult.data);
  sendJson(res, result.status, result.body);
}
