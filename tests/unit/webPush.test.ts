import { describe, expect, it } from 'vitest';
import {
  base64UrlDecode,
  base64UrlEncode,
  buildVapidAuthorizationHeader,
  encryptWebPushPayload,
  generateVapidKeyPair,
  sendWebPush,
} from '../../src/worker/infrastructure/webPush';

describe('Web Push RFC 8291 & RFC 8292 (Web Crypto)', () => {
  it('matches RFC 8291 Appendix A test vector byte-for-byte', async () => {
    const plaintext = new TextEncoder().encode('When I grow up, I want to be a watermelon');
    const result = await encryptWebPushPayload({
      plaintext,
      receiverPublicKeyB64:
        'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
      receiverAuthSecretB64: 'BTBZMqHH6r4Tts7J_aSIgg',
      override: {
        salt: base64UrlDecode('DGv6ra1nlYgDCS1FRnbzlw'),
        asPublicKey: base64UrlDecode(
          'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8',
        ),
        asPrivateKey: base64UrlDecode('yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw'),
        recordSize: 4096,
      },
    });

    expect(base64UrlEncode(result.ecdhSecret)).toBe('kyrL1jIIOHEzg3sM2ZWRHDRB62YACZhhSlknJ672kSs');
    expect(base64UrlEncode(result.ikm)).toBe('S4lYMb_L0FxCeq0WhDx813KgSYqU26kOyzWUdsXYyrg');
    expect(base64UrlEncode(result.body)).toBe(
      'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN',
    );
  });

  it('signs verifiable ES256 VAPID JWT and formats Authorization header', async () => {
    const keys = await generateVapidKeyPair();
    const { authorization, jwt, audience } = await buildVapidAuthorizationHeader({
      endpoint: 'https://web.push.apple.com/QABC123',
      vapid: {
        subject: 'mailto:owner@example.com',
        publicKey: keys.publicKey,
        privateKey: keys.privateKey,
      },
      nowSeconds: 1700000000,
      ttlSeconds: 3600,
    });

    expect(audience).toBe('https://web.push.apple.com');
    expect(authorization).toBe(`vapid t=${jwt}, k=${keys.publicKey}`);
    const parts = jwt.split('.');
    expect(parts).toHaveLength(3);

    const pubRaw = base64UrlDecode(keys.publicKey);
    const verifyKey = await crypto.subtle.importKey(
      'raw',
      new Uint8Array(pubRaw).buffer as ArrayBuffer,
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['verify'],
    );
    const sig = base64UrlDecode(parts[2]!);
    const valid = await crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      verifyKey,
      new Uint8Array(sig).buffer as ArrayBuffer,
      new TextEncoder().encode(`${parts[0]}.${parts[1]}`),
    );
    expect(valid).toBe(true);
  });

  it('classifies HTTP 201, 410, and 503 responses accurately', async () => {
    const keys = await generateVapidKeyPair();
    const sub = {
      endpoint: 'https://web.push.apple.com/QTest',
      p256dh:
        'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
      auth: 'BTBZMqHH6r4Tts7J_aSIgg',
    };
    const vapid = { subject: 'mailto:test@example.com', ...keys };

    const ok = await sendWebPush({
      subscription: sub,
      payload: { title: 'Test' },
      vapid,
      fetchFn: async () => new Response(null, { status: 201 }),
    });
    expect(ok.kind).toBe('accepted');

    const gone = await sendWebPush({
      subscription: sub,
      payload: { title: 'Test' },
      vapid,
      fetchFn: async () => new Response(null, { status: 410 }),
    });
    expect(gone.kind).toBe('gone');

    const retry = await sendWebPush({
      subscription: sub,
      payload: { title: 'Test' },
      vapid,
      fetchFn: async () => new Response(null, { status: 503 }),
    });
    expect(retry.kind).toBe('retryable');
  });
});
