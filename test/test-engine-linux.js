'use strict';
// Engine letter->mountpoint plumbing, offline: fake server + stub mounter.
// No Telegram, rclone, FUSE, or Electron.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Engine } = require('../src/engine');

(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tdengine-'));
  const saved = [];
  const config = {};
  const e = new Engine({
    dataDir: tmp, rclonePath: '/nonexistent/rclone', config,
    saveConfig: (c) => saved.push({ ...c }), log: () => {}, platform: 'linux',
  });

  // State before mount: platform + default mountpoint, no letter mount, no WinFsp/miniaturas.
  let s = e.state();
  assert.strictEqual(s.platform, 'linux');
  assert.strictEqual(s.mounted, null);
  assert.strictEqual(s.mountpoint, path.join(os.homedir(), 'Tele2Drive'));
  assert.strictEqual(s.winfsp, true, 'WinFsp banner must never show on Linux');
  assert.strictEqual(s.miniaturas.ligado, false);
  assert.strictEqual(s.miniaturas.disponivel, false);
  assert.deepStrictEqual(await e.refreshLetters(), []);
  console.log('OK: linux state (platform, default mountpoint, no winfsp/miniaturas)');

  // Mount: chosen folder is persisted, passed to the mounter, miniaturas never start.
  e.server = { port: 12345, active: new Map() };
  e.token = 'tok';
  let captured = null;
  let miniStarted = false;
  e.miniaturas.iniciar = () => { miniStarted = true; };
  e.mounter.mount = async (opts) => {
    captured = opts;
    e.mounter.mountpoint = opts.mountpoint;
    e.mounter.mode = 'rclone';
    return { mode: 'rclone', mountpoint: opts.mountpoint };
  };
  const target = path.join(tmp, 'MinhaPasta');
  s = await e.mount(target);
  assert.strictEqual(captured.mountpoint, target);
  assert.strictEqual(captured.letter, undefined, 'no drive letter on Linux');
  assert.strictEqual(captured.port, 12345);
  assert.strictEqual(config.mountpoint, target, 'mountpoint persisted in config');
  assert.ok(saved.some((c) => c.mountpoint === target), 'saveConfig called with mountpoint');
  assert.strictEqual(miniStarted, false, 'miniaturas must not start on Linux');
  assert.deepStrictEqual(s.mounted, { mountpoint: target, mode: 'rclone' });
  assert.strictEqual(s.mountpoint, target);
  assert.strictEqual(e.status, 'montado');
  console.log('OK: linux mount passes + persists mountpoint, state reports it');

  // Already mounted: second mount is a no-op; ~/ expansion; remount-needed flag.
  captured = null;
  await e.mount(path.join(tmp, 'Outra'));
  assert.strictEqual(captured, null, 'second mount while mounted is a no-op');
  assert.strictEqual(e.setOpcoesCache({ modoEnvio: 'cache' }), true, 'cache-mode change needs remount while mounted');
  e.setMiniaturas(true);
  assert.strictEqual(miniStarted, false, 'setMiniaturas(true) is ignored on Linux');
  assert.strictEqual(e.state().miniaturas.ligado, false);
  console.log('OK: already-mounted no-op, remount flag, miniaturas stay off');

  // Unmount via stub mounter clears status.
  e.mounter.unmount = async () => { e.mounter.mountpoint = null; e.mounter.mode = null; };
  await e.unmount();
  assert.strictEqual(e.status, 'conectado');
  assert.strictEqual(e.state().mounted, null);
  config.mountpoint = '~/Tele2DriveTeste';
  assert.strictEqual(e.state().mountpoint, path.join(os.homedir(), 'Tele2DriveTeste'), '~/ expands');
  console.log('OK: unmount + ~/ expansion');

  // Windows shape unchanged: letter fields, miniaturas available.
  const w = new Engine({
    dataDir: tmp, rclonePath: '/nonexistent/rclone.exe', config: { letter: 'T' },
    saveConfig: () => {}, log: () => {}, platform: 'win32',
  });
  w.mounter.letter = 'T';
  w.mounter.mode = 'rclone';
  const ws = w.state();
  assert.strictEqual(ws.platform, 'win32');
  assert.deepStrictEqual(ws.mounted, { letter: 'T', mode: 'rclone' });
  assert.strictEqual(ws.letter, 'T');
  assert.strictEqual(ws.miniaturas.disponivel, true);
  console.log('OK: windows state shape unchanged');

  console.log('All engine linux plumbing tests passed.');
})().catch((err) => { console.error(err); process.exit(1); });
