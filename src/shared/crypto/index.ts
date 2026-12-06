// src/shared/crypto/index.ts

const metaEnv = (import.meta as unknown as { env?: Record<string, string | undefined> }).env || {};

const STORAGE_SECRET =
  (metaEnv.VITE_STORAGE_SECRET || '').trim() || 'snapreply-local-vault-key-v1';

const PAYLOAD_SECRET = (metaEnv.VITE_PAYLOAD_SECRET || '').trim();

const ENCRYPTED_PREFIX = 'sr_enc_v1:';

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function fromBase64(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function deriveAesKey(secret: string): Promise<CryptoKey> {
  const enc = new TextEncoder();
  const hash = await crypto.subtle.digest('SHA-256', enc.encode(secret));
  return crypto.subtle.importKey('raw', hash, { name: 'AES-GCM' }, false, [
    'encrypt',
    'decrypt',
  ]);
}

export async function encryptString(plaintext: string, secret = STORAGE_SECRET): Promise<string> {
  if (typeof crypto === 'undefined' || !crypto.subtle) {
    return plaintext;
  }
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveAesKey(secret);
  const encoded = new TextEncoder().encode(plaintext);
  const cipherBuf = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoded);
  const cipherBytes = new Uint8Array(cipherBuf);
  return `${ENCRYPTED_PREFIX}${toBase64(iv)}.${toBase64(cipherBytes)}`;
}

export async function decryptString(ciphertext: string, secret = STORAGE_SECRET): Promise<string> {
  if (!ciphertext.startsWith(ENCRYPTED_PREFIX)) {
    // Backward-compatible fallback for unencrypted legacy values
    return ciphertext;
  }
  if (typeof crypto === 'undefined' || !crypto.subtle) {
    throw new Error('Web Crypto API is unavailable for decryption.');
  }

  const body = ciphertext.slice(ENCRYPTED_PREFIX.length);
  const [ivB64, dataB64] = body.split('.');
  if (!ivB64 || !dataB64) {
    throw new Error('Corrupted encrypted payload.');
  }

  const iv = fromBase64(ivB64);
  const data = fromBase64(dataB64);
  const key = await deriveAesKey(secret);
  const plainBuf = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: iv as BufferSource },
    key,
    data as BufferSource
  );
  return new TextDecoder().decode(plainBuf);
}

export async function encryptJson<T>(value: T): Promise<string> {
  return encryptString(JSON.stringify(value), STORAGE_SECRET);
}

export async function decryptJson<T>(raw: unknown): Promise<T | null> {
  if (raw == null) return null;
  if (typeof raw === 'object') {
    // Legacy unencrypted object stored in chrome.storage.local
    return raw as T;
  }
  if (typeof raw === 'string') {
    const plain = await decryptString(raw, STORAGE_SECRET);
    return JSON.parse(plain) as T;
  }
  return null;
}

/**
 * Network payload/response AES-GCM encryption for encrypted proxy transport.
 */
export function isEncryptedProxyConfigured(): boolean {
  const proxyUrl = (metaEnv.VITE_PROXY_URL || '').trim();
  return Boolean(proxyUrl && PAYLOAD_SECRET);
}

export function getEncryptedProxyUrl(): string {
  return (metaEnv.VITE_PROXY_URL || '').trim().replace(/\/+$/, '');
}

export async function encryptNetworkPayload<T>(payload: T): Promise<{ iv: string; data: string }> {
  if (!PAYLOAD_SECRET) {
    throw new Error('VITE_PAYLOAD_SECRET is not configured.');
  }
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveAesKey(PAYLOAD_SECRET);
  const encoded = new TextEncoder().encode(JSON.stringify(payload));
  const cipherBuf = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoded);
  return {
    iv: toBase64(iv),
    data: toBase64(new Uint8Array(cipherBuf)),
  };
}

export async function decryptNetworkPayload<T>(envelope: { iv: string; data: string }): Promise<T> {
  if (!PAYLOAD_SECRET) {
    throw new Error('VITE_PAYLOAD_SECRET is not configured.');
  }
  const iv = fromBase64(envelope.iv);
  const data = fromBase64(envelope.data);
  const key = await deriveAesKey(PAYLOAD_SECRET);
  const plainBuf = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: iv as BufferSource },
    key,
    data as BufferSource
  );
  return JSON.parse(new TextDecoder().decode(plainBuf)) as T;
}
