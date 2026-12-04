const textEncoder = new TextEncoder();

export interface VapidConfig {
  subject: string;
  publicKey: string;
  privateKey: string;
}

export interface PushSubscriptionRecord {
  endpoint: string;
  p256dh: string;
  auth: string;
}

export interface DeterministicEncryptionOverride {
  salt: Uint8Array;
  asPublicKey: Uint8Array;
  asPrivateKey: Uint8Array;
  recordSize?: number;
}

export type PushDeliveryOutcome =
  | { kind: 'accepted'; status: number }
  | { kind: 'gone'; status: number; message: string }
  | { kind: 'retryable'; status: number; message: string }
  | { kind: 'permanent_error'; status: number; message: string };

export function base64UrlEncode(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function base64UrlDecode(input: string): Uint8Array {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (input.length % 4)) % 4);
  const binary = atob(padded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function concatBytes(...arrays: Uint8Array[]): Uint8Array {
  const total = arrays.reduce((acc, arr) => acc + arr.length, 0);
  const result = new Uint8Array(total);
  let offset = 0;
  for (const arr of arrays) {
    result.set(arr, offset);
    offset += arr.length;
  }
  return result;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

function splitUncompressedP256(publicKeyBytes: Uint8Array): { x: Uint8Array; y: Uint8Array } {
  if (publicKeyBytes.length !== 65 || publicKeyBytes[0] !== 0x04) {
    throw new Error('Invalid uncompressed P-256 public key');
  }
  return {
    x: publicKeyBytes.slice(1, 33),
    y: publicKeyBytes.slice(33, 65),
  };
}

export async function generateVapidKeyPair(): Promise<{ publicKey: string; privateKey: string }> {
  const pair = (await crypto.subtle.generateKey(
    { name: 'ECDSA', namedCurve: 'P-256' },
    true,
    ['sign', 'verify'],
  )) as CryptoKeyPair;

  const jwk = (await crypto.subtle.exportKey('jwk', pair.privateKey)) as JsonWebKey;
  if (!jwk.d || !jwk.x || !jwk.y) {
    throw new Error('Failed to export generated VAPID JWK');
  }

  const pubBytes = concatBytes(new Uint8Array([0x04]), base64UrlDecode(jwk.x), base64UrlDecode(jwk.y));
  return {
    publicKey: base64UrlEncode(pubBytes),
    privateKey: jwk.d,
  };
}

export async function importVapidSigningKey(
  publicKeyB64: string,
  privateKeyB64: string,
): Promise<CryptoKey> {
  const pubBytes = base64UrlDecode(publicKeyB64);
  const { x, y } = splitUncompressedP256(pubBytes);
  return crypto.subtle.importKey(
    'jwk',
    {
      kty: 'EC',
      crv: 'P-256',
      d: privateKeyB64,
      x: base64UrlEncode(x),
      y: base64UrlEncode(y),
      ext: true,
    },
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign'],
  );
}

/**
 * Normalizes ECDSA signature to raw 64-byte IEEE P1363 (r || s) expected by JWT ES256.
 * Web Crypto returns P1363 directly, but this guards against unexpected DER encoding.
 */
function ensureP1363Signature(sig: Uint8Array): Uint8Array {
  if (sig.length === 64) {
    return sig;
  }
  if (sig[0] === 0x30) {
    let offset = 2;
    if (sig[1]! & 0x80) {
      offset = 2 + (sig[1]! & 0x7f);
    }
    if (sig[offset] !== 0x02) throw new Error('Invalid DER signature');
    const rLen = sig[offset + 1]!;
    const rBytes = sig.slice(offset + 2, offset + 2 + rLen);
    offset = offset + 2 + rLen;
    if (sig[offset] !== 0x02) throw new Error('Invalid DER signature');
    const sLen = sig[offset + 1]!;
    const sBytes = sig.slice(offset + 2, offset + 2 + sLen);

    const out = new Uint8Array(64);
    const rTrim = rBytes.length > 32 ? rBytes.slice(rBytes.length - 32) : rBytes;
    const sTrim = sBytes.length > 32 ? sBytes.slice(sBytes.length - 32) : sBytes;
    out.set(rTrim, 32 - rTrim.length);
    out.set(sTrim, 64 - sTrim.length);
    return out;
  }
  throw new Error(`Unexpected ECDSA signature length: ${sig.length}`);
}

export async function buildVapidAuthorizationHeader(params: {
  endpoint: string;
  vapid: VapidConfig;
  signingKey?: CryptoKey;
  nowSeconds?: number;
  ttlSeconds?: number;
}): Promise<{ authorization: string; jwt: string; audience: string }> {
  const endpointUrl = new URL(params.endpoint);
  const audience = endpointUrl.origin;
  const nowSec = params.nowSeconds ?? Math.floor(Date.now() / 1000);
  const exp = nowSec + (params.ttlSeconds ?? 12 * 3600);

  const headerB64 = base64UrlEncode(textEncoder.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const payloadB64 = base64UrlEncode(
    textEncoder.encode(
      JSON.stringify({
        aud: audience,
        exp,
        sub: params.vapid.subject,
      }),
    ),
  );
  const signingInput = `${headerB64}.${payloadB64}`;

  const key =
    params.signingKey ?? (await importVapidSigningKey(params.vapid.publicKey, params.vapid.privateKey));

  const rawSig = new Uint8Array(
    await crypto.subtle.sign(
      { name: 'ECDSA', hash: 'SHA-256' },
      key,
      textEncoder.encode(signingInput),
    ),
  );
  const p1363Sig = ensureP1363Signature(rawSig);
  const jwt = `${signingInput}.${base64UrlEncode(p1363Sig)}`;

  return {
    authorization: `vapid t=${jwt}, k=${params.vapid.publicKey}`,
    jwt,
    audience,
  };
}

/**
 * Encrypts a Web Push payload following RFC 8291 (aes128gcm content encoding).
 */
export async function encryptWebPushPayload(params: {
  plaintext: Uint8Array;
  receiverPublicKeyB64: string;
  receiverAuthSecretB64: string;
  paddingLength?: number;
  override?: DeterministicEncryptionOverride;
}): Promise<{
  body: Uint8Array;
  ecdhSecret: Uint8Array;
  ikm: Uint8Array;
  cek: Uint8Array;
  nonce: Uint8Array;
}> {
  const uaPublicBytes = base64UrlDecode(params.receiverPublicKeyB64);
  const authSecret = base64UrlDecode(params.receiverAuthSecretB64);

  if (uaPublicBytes.length !== 65 || uaPublicBytes[0] !== 0x04) {
    throw new Error('Receiver p256dh key must be 65-byte uncompressed P-256 point');
  }
  if (authSecret.length !== 16) {
    throw new Error('Receiver auth secret must be 16 bytes');
  }

  const uaPublicCryptoKey = await crypto.subtle.importKey(
    'raw',
    toArrayBuffer(uaPublicBytes),
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    [],
  );

  let asPublicBytes: Uint8Array;
  let asPrivateCryptoKey: CryptoKey;

  if (params.override) {
    asPublicBytes = params.override.asPublicKey;
    const { x, y } = splitUncompressedP256(asPublicBytes);
    asPrivateCryptoKey = await crypto.subtle.importKey(
      'jwk',
      {
        kty: 'EC',
        crv: 'P-256',
        d: base64UrlEncode(params.override.asPrivateKey),
        x: base64UrlEncode(x),
        y: base64UrlEncode(y),
        ext: true,
      },
      { name: 'ECDH', namedCurve: 'P-256' },
      false,
      ['deriveBits'],
    );
  } else {
    const ephemeral = (await crypto.subtle.generateKey(
      { name: 'ECDH', namedCurve: 'P-256' },
      true,
      ['deriveBits'],
    )) as CryptoKeyPair;
    asPublicBytes = new Uint8Array((await crypto.subtle.exportKey('raw', ephemeral.publicKey)) as ArrayBuffer);
    asPrivateCryptoKey = ephemeral.privateKey;
  }

  const ecdhSecret = new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: 'ECDH', public: uaPublicCryptoKey } as unknown as Parameters<SubtleCrypto['deriveBits']>[0],
      asPrivateCryptoKey,
      256,
    ),
  );

  const ecdhHkdfKey = await crypto.subtle.importKey('raw', toArrayBuffer(ecdhSecret), 'HKDF', false, ['deriveBits']);
  const keyInfo = concatBytes(textEncoder.encode('WebPush: info\x00'), uaPublicBytes, asPublicBytes);
  const ikm = new Uint8Array(
    await crypto.subtle.deriveBits(
      {
        name: 'HKDF',
        hash: 'SHA-256',
        salt: toArrayBuffer(authSecret),
        info: toArrayBuffer(keyInfo),
      },
      ecdhHkdfKey,
      256,
    ),
  );

  const salt = params.override ? params.override.salt : crypto.getRandomValues(new Uint8Array(16));
  if (salt.length !== 16) {
    throw new Error('Salt must be 16 bytes');
  }

  const ikmHkdfKey = await crypto.subtle.importKey('raw', toArrayBuffer(ikm), 'HKDF', false, ['deriveBits']);
  const cekInfo = textEncoder.encode('Content-Encoding: aes128gcm\x00');
  const nonceInfo = textEncoder.encode('Content-Encoding: nonce\x00');

  const [cekBits, nonceBits] = await Promise.all([
    crypto.subtle.deriveBits(
      {
        name: 'HKDF',
        hash: 'SHA-256',
        salt: toArrayBuffer(salt),
        info: toArrayBuffer(cekInfo),
      },
      ikmHkdfKey,
      128,
    ),
    crypto.subtle.deriveBits(
      {
        name: 'HKDF',
        hash: 'SHA-256',
        salt: toArrayBuffer(salt),
        info: toArrayBuffer(nonceInfo),
      },
      ikmHkdfKey,
      96,
    ),
  ]);

  const cek = new Uint8Array(cekBits);
  const nonce = new Uint8Array(nonceBits);

  const paddingLen = Math.max(0, params.paddingLength ?? 0);
  const recordPlaintext = new Uint8Array(params.plaintext.length + 1 + paddingLen);
  recordPlaintext.set(params.plaintext, 0);
  recordPlaintext[params.plaintext.length] = 0x02;

  const aesKey = await crypto.subtle.importKey('raw', toArrayBuffer(cek), { name: 'AES-GCM' }, false, ['encrypt']);
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: toArrayBuffer(nonce), tagLength: 128 },
      aesKey,
      toArrayBuffer(recordPlaintext),
    ),
  );

  const recordSize = params.override?.recordSize ?? 4096;
  const header = new Uint8Array(16 + 4 + 1 + asPublicBytes.length);
  header.set(salt, 0);
  new DataView(header.buffer).setUint32(16, recordSize, false);
  header[20] = asPublicBytes.length;
  header.set(asPublicBytes, 21);

  return {
    body: concatBytes(header, ciphertext),
    ecdhSecret,
    ikm,
    cek,
    nonce,
  };
}

export async function sendWebPush(params: {
  subscription: PushSubscriptionRecord;
  payload: unknown;
  vapid: VapidConfig;
  signingKey?: CryptoKey;
  cachedJwtByOrigin?: Map<string, string>;
  ttlSeconds?: number;
  urgency?: 'very-low' | 'low' | 'normal' | 'high';
  topic?: string;
  fetchFn?: typeof fetch;
}): Promise<PushDeliveryOutcome> {
  const plaintext = textEncoder.encode(
    typeof params.payload === 'string' ? params.payload : JSON.stringify(params.payload),
  );

  const encrypted = await encryptWebPushPayload({
    plaintext,
    receiverPublicKeyB64: params.subscription.p256dh,
    receiverAuthSecretB64: params.subscription.auth,
  });

  const endpointUrl = new URL(params.subscription.endpoint);
  const origin = endpointUrl.origin;
  let authorization: string;

  const cachedJwt = params.cachedJwtByOrigin?.get(origin);
  if (cachedJwt) {
    authorization = `vapid t=${cachedJwt}, k=${params.vapid.publicKey}`;
  } else {
    const authResult = await buildVapidAuthorizationHeader({
      endpoint: params.subscription.endpoint,
      vapid: params.vapid,
      ...(params.signingKey ? { signingKey: params.signingKey } : {}),
    });
    authorization = authResult.authorization;
    params.cachedJwtByOrigin?.set(origin, authResult.jwt);
  }

  const headers: Record<string, string> = {
    Authorization: authorization,
    'Content-Encoding': 'aes128gcm',
    'Content-Type': 'application/octet-stream',
    TTL: String(params.ttlSeconds ?? 3600),
    Urgency: params.urgency ?? 'normal',
  };
  if (params.topic) {
    headers['Topic'] = params.topic;
  }

  const doFetch = params.fetchFn ?? fetch;
  try {
    const res = await doFetch(params.subscription.endpoint, {
      method: 'POST',
      headers,
      body: toArrayBuffer(encrypted.body),
    });

    if (res.status >= 200 && res.status < 300) {
      return { kind: 'accepted', status: res.status };
    }
    if (res.status === 404 || res.status === 410) {
      return { kind: 'gone', status: res.status, message: 'Push subscription expired or unregistered' };
    }
    if (res.status === 429 || res.status >= 500) {
      return { kind: 'retryable', status: res.status, message: `Transient push service status ${res.status}` };
    }
    const text = await res.text().catch(() => '');
    return {
      kind: 'permanent_error',
      status: res.status,
      message: text.slice(0, 240) || `Push service rejected request with ${res.status}`,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Network error sending push';
    return { kind: 'retryable', status: 0, message: msg.slice(0, 240) };
  }
}
