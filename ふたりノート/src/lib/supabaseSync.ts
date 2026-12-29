import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { StorageEnvelope } from '../types';
import { DEFAULT_SORT_CONFIG, resolvePoolName } from './calc';
import { CURRENT_SCHEMA_VERSION, validateStorageEnvelope } from './storage';

export const FUTARI_NOTES_TABLE = 'futari_notes';
export const SYNC_META_STORAGE_KEY = 'futari-note:sync:v1';

export type SyncStatus = 'disabled' | 'idle' | 'syncing' | 'synced' | 'error';

export interface SyncMeta {
  roomId: string;
  lastSyncedAt: string | null;
}

export type PullRoomResult =
  | { ok: true; found: false }
  | { ok: true; found: true; envelope: StorageEnvelope; remoteUpdatedAt: string }
  | { ok: false; message: string };

export type PushRoomResult =
  | { ok: true; syncedAt: string }
  | { ok: false; message: string };

const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL ?? '').trim();
const supabaseAnonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY ?? '').trim();

let cachedClient: SupabaseClient | null = null;

export function isSupabaseConfigured(): boolean {
  return (
    Boolean(supabaseUrl) &&
    Boolean(supabaseAnonKey) &&
    (supabaseUrl.startsWith('https://') || supabaseUrl.startsWith('http://'))
  );
}

function getSupabaseClient(): SupabaseClient | null {
  if (!isSupabaseConfigured()) return null;
  if (!cachedClient) {
    cachedClient = createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });
  }
  return cachedClient;
}

export function normalizeRoomId(raw: string): string {
  return raw.trim().replace(/\s+/g, '-').slice(0, 64);
}

export function loadSyncMeta(): SyncMeta {
  try {
    const raw = localStorage.getItem(SYNC_META_STORAGE_KEY);
    if (!raw) return { roomId: '', lastSyncedAt: null };
    const parsed = JSON.parse(raw) as Partial<SyncMeta>;
    return {
      roomId: typeof parsed.roomId === 'string' ? normalizeRoomId(parsed.roomId) : '',
      lastSyncedAt: typeof parsed.lastSyncedAt === 'string' ? parsed.lastSyncedAt : null,
    };
  } catch {
    return { roomId: '', lastSyncedAt: null };
  }
}

export function saveSyncMeta(meta: SyncMeta): void {
  try {
    localStorage.setItem(
      SYNC_META_STORAGE_KEY,
      JSON.stringify({
        roomId: normalizeRoomId(meta.roomId),
        lastSyncedAt: meta.lastSyncedAt,
      }),
    );
  } catch (err) {
    console.warn('Failed to persist sync metadata:', err);
  }
}

function formatSupabaseErrorMessage(
  err: { message?: string; code?: string } | null | undefined,
  action: '取得' | '保存',
): string {
  const raw = err?.message ?? '';
  const code = err?.code ?? '';

  if (code === '42P01' || code === 'PGRST205' || raw.includes('does not exist')) {
    return `Supabaseにテーブル（public.${FUTARI_NOTES_TABLE}）が見つかりませんでした。`;
  }
  if (code === '42703' || raw.includes('column')) {
    return `テーブルの列構成（room_id / data / updated_at）が一致していない可能性があります。`;
  }
  if (code === '42501' || raw.toLowerCase().includes('row-level security') || raw.toLowerCase().includes('permission')) {
    return `Supabaseのアクセス権限（RLSポリシー）で${action}が拒否されました。`;
  }
  if (
    raw.toLowerCase().includes('invalid api key') ||
    raw.toLowerCase().includes('jwt') ||
    code === 'PGRST301'
  ) {
    return 'SupabaseのAPIキー（VITE_SUPABASE_ANON_KEY）が無効です。';
  }
  if (raw.toLowerCase().includes('failed to fetch') || raw.toLowerCase().includes('network')) {
    return `通信エラーのためSupabaseから${action}できませんでした。端末内データで動作中です。`;
  }
  return `Supabaseへの${action}に失敗しました。しばらくしてから「今すぐ同期」をお試しください。`;
}

function sanitizeEnvelopeForRemote(envelope: StorageEnvelope): StorageEnvelope {
  const sortConfig =
    envelope.sortConfig && envelope.sortConfig.field !== 'relevance'
      ? envelope.sortConfig
      : { ...DEFAULT_SORT_CONFIG };

  return {
    ...envelope,
    version: CURRENT_SCHEMA_VERSION,
    poolName: resolvePoolName(envelope.poolName),
    sortConfig,
    updatedAt: envelope.updatedAt || new Date().toISOString(),
  };
}

export async function pullRoomData(roomId: string): Promise<PullRoomResult> {
  const client = getSupabaseClient();
  if (!client) {
    return { ok: false, message: 'Supabaseの環境変数が未設定のため、端末内のみで動作しています。' };
  }

  const normalizedRoomId = normalizeRoomId(roomId);
  if (!normalizedRoomId) {
    return { ok: false, message: '共有ルームIDを入力してください。' };
  }

  try {
    const { data, error } = await client
      .from(FUTARI_NOTES_TABLE)
      .select('room_id, data, updated_at')
      .eq('room_id', normalizedRoomId)
      .maybeSingle();

    if (error) {
      console.warn('[supabaseSync] pull error:', error);
      return { ok: false, message: formatSupabaseErrorMessage(error, '取得') };
    }

    if (!data) {
      return { ok: true, found: false };
    }

    const row = data as { data?: unknown; updated_at?: string | null };
    const validated = validateStorageEnvelope(row.data);
    if (!validated.ok) {
      console.warn('[supabaseSync] invalid remote payload:', validated.error);
      return { ok: false, message: `リモートデータの形式を確認できませんでした（${validated.error}）。` };
    }

    const remoteUpdatedAt =
      typeof row.updated_at === 'string' && row.updated_at
        ? row.updated_at
        : validated.data.updatedAt;

    return {
      ok: true,
      found: true,
      envelope: {
        ...validated.data,
        updatedAt: remoteUpdatedAt,
      },
      remoteUpdatedAt,
    };
  } catch (err) {
    console.warn('[supabaseSync] pull exception:', err);
    return {
      ok: false,
      message: formatSupabaseErrorMessage(
        err instanceof Error ? { message: err.message } : undefined,
        '取得',
      ),
    };
  }
}

export async function pushRoomData(roomId: string, envelope: StorageEnvelope): Promise<PushRoomResult> {
  const client = getSupabaseClient();
  if (!client) {
    return { ok: false, message: 'Supabaseの環境変数が未設定のため、端末内のみで動作しています。' };
  }

  const normalizedRoomId = normalizeRoomId(roomId);
  if (!normalizedRoomId) {
    return { ok: false, message: '共有ルームIDを入力してください。' };
  }

  const payload = sanitizeEnvelopeForRemote(envelope);

  try {
    const { error } = await client.from(FUTARI_NOTES_TABLE).upsert(
      {
        room_id: normalizedRoomId,
        data: payload,
        updated_at: payload.updatedAt,
      },
      { onConflict: 'room_id' },
    );

    if (error) {
      console.warn('[supabaseSync] push error:', error);
      return { ok: false, message: formatSupabaseErrorMessage(error, '保存') };
    }

    return { ok: true, syncedAt: payload.updatedAt };
  } catch (err) {
    console.warn('[supabaseSync] push exception:', err);
    return {
      ok: false,
      message: formatSupabaseErrorMessage(
        err instanceof Error ? { message: err.message } : undefined,
        '保存',
      ),
    };
  }
}
