import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const isLocal = process.argv.includes('--local');
const isRotate = process.argv.includes('--rotate');
const workerName = 'lifehub';
const dbName = 'lifehub-db';

function generateHighEntropyAccessKey() {
  // 24 random bytes = 192 bits of cryptographically secure entropy
  const raw = crypto.randomBytes(24).toString('base64url');
  return `lh_${raw}`;
}

function hashAccessKey(accessKey) {
  const saltHex = crypto.randomBytes(16).toString('hex');
  const digestHex = crypto
    .createHash('sha256')
    .update(`${saltHex}:${accessKey}`, 'utf8')
    .digest('hex');
  return `sha256$${saltHex}$${digestHex}`;
}

function resolveWranglerBin() {
  const binName = process.platform === 'win32' ? 'wrangler.cmd' : 'wrangler';
  const localBin = path.resolve(process.cwd(), 'node_modules', '.bin', binName);
  return fs.existsSync(localBin) ? localBin : binName;
}

function runWrangler(args, stdinValue) {
  const bin = resolveWranglerBin();
  if (process.platform === 'win32') {
    execFileSync('cmd.exe', ['/c', bin, ...args], {
      input: stdinValue,
      stdio: [stdinValue !== undefined ? 'pipe' : 'inherit', 'inherit', 'inherit'],
    });
    return;
  }
  execFileSync(bin, args, {
    input: stdinValue,
    stdio: [stdinValue !== undefined ? 'pipe' : 'inherit', 'inherit', 'inherit'],
  });
}

function updateDevVars(hashValue) {
  const devVarsPath = path.resolve(process.cwd(), '.dev.vars');
  const existing = fs.existsSync(devVarsPath) ? fs.readFileSync(devVarsPath, 'utf8') : '';
  const lines = existing ? existing.split(/\r?\n/) : [];
  let updated = false;
  const nextLines = lines.map((line) => {
    if (line.startsWith('ACCESS_KEY_HASH=')) {
      updated = true;
      return `ACCESS_KEY_HASH=${hashValue}`;
    }
    return line;
  });
  if (!updated) {
    nextLines.push(`ACCESS_KEY_HASH=${hashValue}`);
  }
  fs.writeFileSync(devVarsPath, `${nextLines.filter((l, i, arr) => i < arr.length - 1 || l !== '').join('\n')}\n`, 'utf8');
}

function main() {
  const accessKey = generateHighEntropyAccessKey();
  const hashValue = hashAccessKey(accessKey);

  if (isLocal) {
    console.log('Dang cap nhat ACCESS_KEY_HASH cho moi truong cuc bo (.dev.vars)...');
    updateDevVars(hashValue);
    try {
      runWrangler([
        'd1',
        'execute',
        dbName,
        '--local',
        '--command',
        "UPDATE sessions SET revoked_at = datetime('now') WHERE revoked_at IS NULL;",
      ]);
    } catch {
      // Local D1 may not be initialized yet
    }
  } else {
    console.log(
      isRotate
        ? 'Dang doi ma truy cap moi va thu hoi cac phien dang nhap cu tren Cloudflare Worker...'
        : 'Dang nap hash ma truy cap ca nhan vao Cloudflare Worker Secret (ACCESS_KEY_HASH)...',
    );
    runWrangler(['secret', 'put', 'ACCESS_KEY_HASH', '--name', workerName], hashValue);
    console.log('Dang thu hoi cac phien dang nhap cu trong Cloudflare D1...');
    runWrangler([
      'd1',
      'execute',
      dbName,
      '--remote',
      '--command',
      "UPDATE sessions SET revoked_at = datetime('now') WHERE revoked_at IS NULL;",
      '-y',
    ]);
  }

  console.log('');
  console.log('====================================================================');
  console.log('THIET LAP MA TRUY CAP CA NHAN LIFEHUB THANH CONG (192-bit entropy)');
  console.log('====================================================================');
  console.log('');
  console.log(`Ma truy cap cua ban:  ${accessKey}`);
  console.log('');
  console.log('Luu y quan trong:');
  console.log('1. Chi luu ma nay vao trinh quan ly mat khau ca nhan (Apple Passwords,');
  console.log('   iCloud Keychain, Bitwarden hoac Chrome Password Manager)');
  console.log('   cho trang https://lifehub.hanpath.workers.dev');
  console.log('2. Khong gui ma nay vao chat, khong chup anh chia se, khong luu vao Git.');
  console.log('3. Hash da duoc nap an toan vao Worker Secret ACCESS_KEY_HASH.');
  console.log('4. De doi ma moi bat ky luc nao va thu hoi tat ca phien cu, chay:');
  console.log('   npm run auth:rotate-key');
  console.log('====================================================================');
}

main();
