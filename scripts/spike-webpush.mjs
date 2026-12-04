import {
  base64UrlDecode,
  base64UrlEncode,
  buildVapidAuthorizationHeader,
  encryptWebPushPayload,
  generateVapidKeyPair,
} from '../src/worker/infrastructure/webPush.ts';

// RFC 8291 Appendix A exact test vector
const RFC8291_PLAINTEXT = 'When I grow up, I want to be a watermelon';
const UA_PUBLIC = 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4';
const AUTH_SECRET = 'BTBZMqHH6r4Tts7J_aSIgg';
const SALT = 'DGv6ra1nlYgDCS1FRnbzlw';
const AS_PUBLIC = 'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8';
const AS_PRIVATE = 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw';
const EXPECTED_ECDH = 'kyrL1jIIOHEzg3sM2ZWRHDRB62YACZhhSlknJ672kSs';
const EXPECTED_IKM = 'S4lYMb_L0FxCeq0WhDx813KgSYqU26kOyzWUdsXYyrg';
const EXPECTED_BODY =
  'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN';

async function main() {
  const encrypted = await encryptWebPushPayload({
    plaintext: new TextEncoder().encode(RFC8291_PLAINTEXT),
    receiverPublicKeyB64: UA_PUBLIC,
    receiverAuthSecretB64: AUTH_SECRET,
    override: {
      salt: base64UrlDecode(SALT),
      asPublicKey: base64UrlDecode(AS_PUBLIC),
      asPrivateKey: base64UrlDecode(AS_PRIVATE),
      recordSize: 4096,
    },
  });

  const actualEcdh = base64UrlEncode(encrypted.ecdhSecret);
  const actualIkm = base64UrlEncode(encrypted.ikm);
  const actualBody = base64UrlEncode(encrypted.body);

  if (actualEcdh !== EXPECTED_ECDH || actualIkm !== EXPECTED_IKM || actualBody !== EXPECTED_BODY) {
    console.error('RFC 8291 Appendix A verification FAILED');
    process.exit(1);
  }

  console.info('RFC 8291 Appendix A test vector: PASS');

  const vapid = await generateVapidKeyPair();
  const iterations = 10;
  const start = performance.now();
  for (let i = 0; i < iterations; i += 1) {
    await encryptWebPushPayload({
      plaintext: new TextEncoder().encode('{"title":"LifeHub","body":"On tap tu vung"}'),
      receiverPublicKeyB64: UA_PUBLIC,
      receiverAuthSecretB64: AUTH_SECRET,
    });
    await buildVapidAuthorizationHeader({
      endpoint: 'https://web.push.apple.com/QDummyEndpoint123',
      vapid: {
        subject: 'mailto:test@example.com',
        publicKey: vapid.publicKey,
        privateKey: vapid.privateKey,
      },
    });
  }
  const elapsed = performance.now() - start;
  console.info(
    `Benchmark (${iterations}x full encrypt + VAPID sign): total=${elapsed.toFixed(2)}ms, avg=${(elapsed / iterations).toFixed(2)}ms/push`,
  );
}

main();
