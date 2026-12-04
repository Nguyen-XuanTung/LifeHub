import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import sharp from 'sharp';

const root = process.cwd();
const svgBuffer = readFileSync(resolve(root, 'public/icons/logo.svg'));

async function main() {
  await sharp(svgBuffer).resize(192, 192).png().toFile(resolve(root, 'public/icons/icon-192.png'));
  await sharp(svgBuffer).resize(512, 512).png().toFile(resolve(root, 'public/icons/icon-512.png'));

  // Maskable icon with safe-zone inset (80% inner artwork on #315C49 canvas)
  const inner400 = await sharp(svgBuffer).resize(392, 392).png().toBuffer();
  await sharp({
    create: {
      width: 512,
      height: 512,
      channels: 4,
      background: '#315C49',
    },
  })
    .composite([{ input: inner400, gravity: 'center' }])
    .png()
    .toFile(resolve(root, 'public/icons/icon-maskable-512.png'));

  // Apple touch icon (180x180 opaque)
  await sharp(svgBuffer)
    .resize(180, 180)
    .flatten({ background: '#315C49' })
    .png()
    .toFile(resolve(root, 'public/icons/apple-touch-icon.png'));

  console.info('Generated PWA icons in public/icons/');
}

main();
