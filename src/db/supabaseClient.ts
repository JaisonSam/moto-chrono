import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { CloudMode } from '../types/telemetry';

export const SUPABASE_RUNTIME_CONFIG_KEY = 'moto_chrono_supabase_runtime_v1';

export interface SupabaseRuntimeConfig {
  url: string;
  anonKey: string;
  source: 'env' | 'runtime_storage' | 'unconfigured';
}

let cachedClient: SupabaseClient | null = null;
let cachedConfigKey = '';

function readRuntimeOverride(): { url: string; anonKey: string } | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(SUPABASE_RUNTIME_CONFIG_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { url?: string; anonKey?: string };
    const url = typeof parsed.url === 'string' ? parsed.url.trim() : '';
    const anonKey = typeof parsed.anonKey === 'string' ? parsed.anonKey.trim() : '';
    if (url.startsWith('https://') && anonKey.length > 20) {
      return { url, anonKey };
    }
    return null;
  } catch {
    return null;
  }
}

export function getSupabaseConfig(): SupabaseRuntimeConfig {
  const envUrl =
    typeof import.meta !== 'undefined' && import.meta.env?.VITE_SUPABASE_URL
      ? String(import.meta.env.VITE_SUPABASE_URL).trim()
      : '';
  const envKey =
    typeof import.meta !== 'undefined' && import.meta.env?.VITE_SUPABASE_ANON_KEY
      ? String(import.meta.env.VITE_SUPABASE_ANON_KEY).trim()
      : '';

  if (envUrl.startsWith('https://') && envKey.length > 20) {
    return { url: envUrl, anonKey: envKey, source: 'env' };
  }

  const runtime = readRuntimeOverride();
  if (runtime) {
    return { url: runtime.url, anonKey: runtime.anonKey, source: 'runtime_storage' };
  }

  return { url: '', anonKey: '', source: 'unconfigured' };
}

export function getCloudMode(): CloudMode {
  return getSupabaseConfig().source === 'unconfigured' ? 'local_offline' : 'supabase';
}

export function saveRuntimeSupabaseConfig(url: string, anonKey: string): boolean {
  const cleanUrl = url.trim().replace(/\/+$/, '');
  const cleanKey = anonKey.trim();
  if (!cleanUrl.startsWith('https://') || cleanKey.length < 20) {
    return false;
  }
  try {
    localStorage.setItem(
      SUPABASE_RUNTIME_CONFIG_KEY,
      JSON.stringify({ url: cleanUrl, anonKey: cleanKey }),
    );
    cachedClient = null;
    cachedConfigKey = '';
    return true;
  } catch {
    return false;
  }
}

export function clearRuntimeSupabaseConfig(): void {
  try {
    localStorage.removeItem(SUPABASE_RUNTIME_CONFIG_KEY);
  } catch {
    // Ignore storage failures
  }
  cachedClient = null;
  cachedConfigKey = '';
}

export function getSupabaseClient(): SupabaseClient | null {
  const cfg = getSupabaseConfig();
  if (cfg.source === 'unconfigured') return null;

  const key = `${cfg.url}|${cfg.anonKey}`;
  if (cachedClient && cachedConfigKey === key) {
    return cachedClient;
  }

  cachedClient = createClient(cfg.url, cfg.anonKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
  });
  cachedConfigKey = key;
  return cachedClient;
}
