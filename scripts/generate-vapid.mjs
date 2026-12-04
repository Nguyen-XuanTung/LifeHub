import { generateVapidKeyPair } from '../src/worker/infrastructure/webPush.ts';

async function main() {
  const keys = await generateVapidKeyPair();
  console.info('VAPID_PUBLIC_KEY=' + keys.publicKey);
  console.info('VAPID_PRIVATE_KEY=' + keys.privateKey);
}

main();
