'use strict';
// Linux mount branch, without Telegram, rclone, or FUSE: a fake rclone records
// its arguments and stays alive; mountCheck stands in for /proc/mounts.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Mounter, linuxMountpointMounted } = require('../src/mount');

(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tdmount-'));
  const argsFile = path.join(tmp, 'rclone-args.json');
  const fakeRclone = path.join(tmp, 'rclone');
  fs.writeFileSync(fakeRclone, `#!/usr/bin/env node\nrequire('fs').writeFileSync(${JSON.stringify(argsFile)}, JSON.stringify(process.argv.slice(2)));\nsetInterval(() => {}, 1000);\n`);
  fs.chmodSync(fakeRclone, 0o755);

  const mountpoint = path.join(tmp, 'Tele2Drive');
  let mounted = false;
  const m = new Mounter({
    rclonePath: fakeRclone,
    cacheDir: path.join(tmp, 'cache'),
    platform: 'linux',
    mountCheck: async () => mounted,
    log: () => {},
  });

  // Mount succeeds once the (fake) mount appears in /proc/mounts.
  const mounting = m.mount({ mountpoint, port: 12345, token: 'tok', label: 'Tele2Drive', comCache: false });
  setTimeout(() => { mounted = true; }, 700);
  const r = await mounting;
  assert.deepStrictEqual(r, { mode: 'rclone', mountpoint });
  assert.strictEqual(m.mountpoint, mountpoint);
  assert.strictEqual(m.letter, null);
  assert.ok(fs.statSync(mountpoint).isDirectory(), 'mountpoint folder created');

  const args = JSON.parse(fs.readFileSync(argsFile, 'utf8'));
  assert.deepStrictEqual(args.slice(0, 3), ['mount', 'tele2drive:', mountpoint]);
  assert.ok(!args.join(' ').includes('tok'), 'token must not appear in rclone argv (visible via ps)');
  assert.ok(!args.some((a) => a.startsWith('--webdav-')), 'no --webdav-* flags; remote comes from config file');
  const confArg = args.find((a) => a.startsWith('--config='));
  assert.ok(confArg, '--config points at the generated rclone config');
  const confPath = confArg.slice('--config='.length);
  const conf = fs.readFileSync(confPath, 'utf8');
  assert.ok(conf.includes('[tele2drive]') && conf.includes('type = webdav'));
  assert.ok(conf.includes('url = http://127.0.0.1:12345/'));
  assert.ok(conf.includes('bearer_token = tok'), 'token lives in the config file');
  if (process.platform !== 'win32') {
    assert.strictEqual(fs.statSync(confPath).mode & 0o777, 0o600, 'rclone config with token is 0600');
  }
  assert.ok(!args.some((a) => a.includes('FileSystemName')), 'no WinFsp option on Linux');
  assert.ok(!args.some((a) => a.startsWith('--volname')), 'no --volname on Linux');
  console.log('OK: linux mount spawns rclone FUSE mount, token in 0600 config not argv, no Windows options');

  await m.unmount();
  assert.strictEqual(m.mountpoint, null);
  assert.strictEqual(m.proc, null);
  console.log('OK: unmount clears state (fusermount absent here, rclone stopped directly)');

  // Refuses to mount over a non-empty folder.
  const busy = path.join(tmp, 'busy');
  fs.mkdirSync(busy);
  fs.writeFileSync(path.join(busy, 'keep.txt'), 'mine');
  const m2 = new Mounter({ rclonePath: fakeRclone, cacheDir: path.join(tmp, 'cache'), platform: 'linux', mountCheck: async () => false, log: () => {} });
  await assert.rejects(() => m2.mount({ mountpoint: busy, port: 1, token: 't' }), /not empty/);
  console.log('OK: refuses non-empty mountpoint');

  // Refuses when already mounted, and when rclone is missing.
  const m3 = new Mounter({ rclonePath: fakeRclone, cacheDir: path.join(tmp, 'cache'), platform: 'linux', mountCheck: async () => true, log: () => {} });
  await assert.rejects(() => m3.mount({ mountpoint, port: 1, token: 't' }), /already mounted/);
  const m4 = new Mounter({ rclonePath: path.join(tmp, 'no-rclone'), cacheDir: path.join(tmp, 'cache'), platform: 'linux', mountCheck: async () => false, log: () => {} });
  await assert.rejects(() => m4.mount({ mountpoint, port: 1, token: 't' }), /rclone not found/);
  console.log('OK: already-mounted and missing-rclone errors');

  // Real /proc/mounts parsing: root is mounted, a temp folder is not.
  if (process.platform === 'linux') {
    assert.strictEqual(await linuxMountpointMounted('/'), true);
    assert.strictEqual(await linuxMountpointMounted(mountpoint), false);
    console.log('OK: /proc/mounts check');
  }

  console.log('All linux mount tests passed.');
})().catch((e) => { console.error(e); process.exit(1); });
