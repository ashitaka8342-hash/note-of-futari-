import dotenv from 'dotenv';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const REQUEST_TIMEOUT_MS = 25_000;
const MAX_DECODED_BYTES = 5 * 1024 * 1024;
const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
]);

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

interface ParsedReceiptResponse {
  readable: boolean;
  date: string | null;
  amount: number | null;
  title: string | null;
  suggestedNote: string | null;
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

async function startServer() {
  const app = express();

  app.use(express.json({ limit: '8mb' }));

  app.use((err: Error & { type?: string; status?: number }, _req: Request, res: Response, next: NextFunction) => {
    if (err && (err.type === 'entity.too.large' || err.status === 413)) {
      res.status(413).json({
        code: 'PAYLOAD_TOO_LARGE',
        error: '画像サイズが大きすぎます。少し引きで撮影するか、別の画像をお試しください。',
      });
      return;
    }
    if (err instanceof SyntaxError && 'body' in err) {
      res.status(400).json({
        code: 'INVALID_REQUEST',
        error: '送信データの形式が正しくありません。',
      });
      return;
    }
    next(err);
  });

  app.post('/api/receipt/parse', async (req: Request, res: Response) => {
    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({
        code: 'MISSING_KEY',
        error: 'AI読み取りの設定がまだ完了していません。手入力で記録を続けてください。',
      });
      return;
    }

    const body = req.body as { imageBase64?: unknown; mimeType?: unknown };
    if (typeof body?.imageBase64 !== 'string' || !body.imageBase64.trim()) {
      res.status(400).json({
        code: 'INVALID_IMAGE',
        error: '画像データが空です。もう一度撮影または選択してください。',
      });
      return;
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
      res.status(415).json({
        code: 'INVALID_MIME',
        error: '対応していない画像形式です（JPEG / PNG / WebP / HEIC をご利用ください）。',
      });
      return;
    }

    if (!/^[A-Za-z0-9+/=]+$/.test(rawData)) {
      res.status(400).json({
        code: 'INVALID_IMAGE',
        error: '画像データを正しく読み込めませんでした。別の画像をお試しください。',
      });
      return;
    }

    const decodedSize = estimateBase64Bytes(rawData);
    if (decodedSize === 0 || decodedSize > MAX_DECODED_BYTES) {
      res.status(413).json({
        code: 'PAYLOAD_TOO_LARGE',
        error: '画像容量が上限（5MB）を超えています。別の画像を選ぶか、手入力でお試しください。',
      });
      return;
    }

    try {
      const interaction = await withTimeout(
        ai.interactions.create({
          model: 'gemini-helium',
          system_instruction:
            'あなたは日本のレシート・領収書・決済スクリーンショットの読み取りアシスタントです。画像から支払日、合計金額（税込・円・整数）、店名または用途、短い補足メモを抽出してください。レシートではない・ぼやけていて読めない場合は readable を false にしてください。推測で架空の金額を作らないでください。',
          input: [
            {
              type: 'image',
              mime_type: mimeType,
              data: rawData,
            },
            {
              type: 'text',
              text:
                'この画像から以下をJSONで返してください。\n' +
                '- readable: 金額または店名が判別できるレシート/領収書なら true、そうでなければ false\n' +
                '- date: 支払日（YYYY-MM-DD形式）。判別できない場合は null\n' +
                '- amount: 最終的な合計支払金額（税込・整数・円）。お預かりやお釣りではなく合計金額。判別できない場合は null\n' +
                '- title: 店名または簡潔な用途（例: "ライフ 渋谷店" や "カフェ"、最大30文字）。判別できない場合は null\n' +
                '- suggestedNote: 品目の短い要約など補足メモ（最大40文字、不要なら null）',
            },
          ],
          generation_config: {
            thinking_level: 'low',
          },
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: {
              type: 'object',
              properties: {
                readable: { type: 'boolean' },
                date: { type: 'string', nullable: true },
                amount: { type: 'integer', nullable: true },
                title: { type: 'string', nullable: true },
                suggestedNote: { type: 'string', nullable: true },
              },
              required: ['readable', 'date', 'amount', 'title', 'suggestedNote'],
            },
          },
          store: false,
        }),
        REQUEST_TIMEOUT_MS,
      );

      const rawText = interaction.output_text?.trim();
      if (!rawText) {
        res.status(422).json({
          code: 'UNREADABLE',
          error: 'レシートの内容を読み取れませんでした。明るい場所で撮り直すか、手入力してください。',
        });
        return;
      }

      const parsed = JSON.parse(rawText) as ParsedReceiptResponse;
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
        res.status(422).json({
          code: 'UNREADABLE',
          error: '文字が読み取りにくい画像でした。撮り直すか、このまま手入力してください。',
        });
        return;
      }

      res.json({
        date: cleanDate,
        amount: cleanAmount,
        title: cleanTitle,
        suggestedNote: cleanNote,
      });
    } catch (error) {
      const err = error as Error & { status?: number };
      if (err?.name === 'TimeoutError' || err?.message === 'REQUEST_TIMEOUT') {
        res.status(504).json({
          code: 'TIMEOUT',
          error: '読み取りがタイムアウトしました。通信環境を確認のうえ再試行してください。',
        });
        return;
      }

      console.error('[receipt/parse error]', err?.message ?? error);

      const status = typeof err?.status === 'number' ? err.status : 500;
      if (status === 429) {
        res.status(429).json({
          code: 'RATE_LIMIT',
          error: '読み取りが混み合っています。少し待ってから再試行してください。',
        });
        return;
      }

      res.status(502).json({
        code: 'API_ERROR',
        error: '読み取りに失敗しました。再試行するか、このまま手入力で記録してください。',
      });
    }
  });

  const isProduction = process.env.NODE_ENV === 'production' && fs.existsSync(path.join(__dirname, 'dist', 'index.html'));

  if (isProduction) {
    const distPath = path.join(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get(/^(?!\/api\/).*/, (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
