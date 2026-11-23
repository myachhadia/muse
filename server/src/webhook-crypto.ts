const IV_BYTES = 12;

export class WebhookKeyError extends Error {
  constructor() {
    super("webhook_key");
    this.name = "WebhookKeyError";
  }
}

/** Encrypt a webhook sender key. The caller stores iv and ciphertext, never the key. */
export async function encryptWebhookKey(
  plain: string,
  secret: string,
): Promise<{ key_iv: string; key_ciphertext: string }> {
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const cipher = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await aesKey(secret), textBytes(plain));
  return { key_iv: bytesToBase64(iv), key_ciphertext: bytesToBase64(new Uint8Array(cipher)) };
}

/** Decrypt a webhook sender key. Throws when the secret or the ciphertext does not match. */
export async function decryptWebhookKey(payload: { key_iv: string; key_ciphertext: string }, secret: string): Promise<string> {
  try {
    const iv = base64ToBytes(payload.key_iv);
    const cipher = base64ToBytes(payload.key_ciphertext);
    if (iv.byteLength !== IV_BYTES) throw new WebhookKeyError();
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, await aesKey(secret), cipher);
    return new TextDecoder().decode(plain);
  } catch (error) {
    if (error instanceof WebhookKeyError) throw error;
    throw new WebhookKeyError();
  }
}

async function aesKey(secret: string): Promise<CryptoKey> {
  const raw = base64ToBytes(secret.trim());
  if (raw.byteLength !== 32) throw new WebhookKeyError();
  const copy = new Uint8Array(raw);
  return crypto.subtle.importKey("raw", copy, "AES-GCM", false, ["encrypt", "decrypt"]);
}

function textBytes(value: string): Uint8Array {
  return new TextEncoder().encode(value);
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function base64ToBytes(value: string): Uint8Array {
  const text = value.trim();
  if (!text || text.length > 4096 || /[^A-Za-z0-9+/=]/.test(text)) throw new WebhookKeyError();
  let binary: string;
  try {
    binary = atob(text);
  } catch {
    throw new WebhookKeyError();
  }
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}
