'use strict';
// Monta o servidor WebDAV local como letra de unidade (Windows) ou pasta (Linux).
// Windows: rclone + WinFsp (rápido, com cache, sem limite de tamanho), com reserva
// pelo cliente WebDAV nativo (net use) — limite de 50 MB por arquivo.
// Linux: rclone mount via FUSE numa pasta (ex.: ~/Tele2Drive); sem WinFsp e sem
// o modo reserva de 50 MB. Requer fuse3 e um binário rclone do Linux.
const { spawn, execFile } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const isLinux = (platform) => platform === 'linux';

// /proc/mounts escapa espaços etc. como \040; desfaz para comparar o mountpoint.
function unescapeMountField(s) {
  return s.replace(/\\(040|011|012|134)/g, (m, oct) => String.fromCharCode(parseInt(oct, 8)));
}

async function linuxMountpointMounted(mountpoint) {
  const target = path.resolve(mountpoint);
  try {
    const txt = await fs.promises.readFile('/proc/mounts', 'utf8');
    return txt.split('\n').some((line) => {
      const fields = line.split(' ');
      return fields.length >= 2 && unescapeMountField(fields[1]) === target;
    });
  } catch { return false; }
}

function winfspInstalled() {
  const candidates = [
    'C:\\Program Files (x86)\\WinFsp\\bin\\winfsp-x64.dll',
    'C:\\Program Files\\WinFsp\\bin\\winfsp-x64.dll',
  ];
  return candidates.some((p) => fs.existsSync(p));
}

// IMPORTANTE: nunca usar fs.*Sync em letras de unidade — este mesmo processo serve
// os arquivos da unidade montada e uma chamada síncrona trava tudo (deadlock).
const driveExists = (L) => new Promise((resolve) => {
  let done = false;
  const finish = (v) => { if (!done) { done = true; clearTimeout(t); resolve(v); } };
  const t = setTimeout(() => finish(true), 3000); // sem resposta = considera ocupada
  fs.promises.access(`${L}:\\`).then(() => finish(true), (e) => finish(e.code !== 'ENOENT'));
});

async function freeLetters(skip) {
  const letters = [];
  for (let c = 68; c <= 90; c++) letters.push(String.fromCharCode(c));
  const used = await Promise.all(letters.map((L) => (L === skip ? true : driveExists(L))));
  return letters.filter((L, i) => !used[i]);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * O rclone cria uma pasta de cache por montagem (o endereço muda a cada vez), e as antigas nunca eram
 * reaproveitadas: em versões anteriores isso enchia o disco C:. Apaga as pastas antigas que não têm
 * nenhum envio pendente ("Dirty"). Devolve {apagados, bytes, mantidas}.
 */
async function limparCacheAntigo(cacheDir, manter) {
  const fsp = fs.promises;
  const r = { apagados: 0, bytes: 0, mantidas: 0 };
  const meta = path.join(cacheDir, 'vfsMeta'), dados = path.join(cacheDir, 'vfs');
  let pastas = [];
  try { pastas = await fsp.readdir(dados); } catch { return r; }
  const tamanho = async (d) => { let t = 0; try { for (const e of await fsp.readdir(d, { withFileTypes: true, recursive: true })) if (e.isFile()) { try { t += (await fsp.stat(path.join(e.parentPath || e.path, e.name))).size; } catch {} } } catch {} return t; };
  const temPendente = async (d) => {
    try {
      for (const e of await fsp.readdir(d, { withFileTypes: true, recursive: true })) {
        if (!e.isFile()) continue;
        const txt = await fsp.readFile(path.join(e.parentPath || e.path, e.name), 'utf8').catch(() => '');
        if (/"Dirty":\s*true/.test(txt)) return true;
      }
    } catch {}
    return false;
  };
  for (const p of pastas) {
    if (manter && p === manter) continue;
    if (await temPendente(path.join(meta, p))) { r.mantidas++; continue; }
    r.bytes += await tamanho(path.join(dados, p));
    await fsp.rm(path.join(dados, p), { recursive: true, force: true }).catch(() => {});
    await fsp.rm(path.join(meta, p), { recursive: true, force: true }).catch(() => {});
    r.apagados++;
  }
  return r;
}

class Mounter {
  // platform/mountCheck são injetáveis para teste; em produção valem os padrões.
  constructor({ rclonePath, cacheDir, log, platform, mountCheck }) {
    this.rclonePath = rclonePath;
    this.cacheDir = cacheDir;
    this.log = log || (() => {});
    this.platform = platform || process.platform;
    this.mountCheck = mountCheck || linuxMountpointMounted;
    this.proc = null;
    this.mode = null;
    this.letter = null;      // Windows: letra da unidade
    this.mountpoint = null;  // Linux: pasta montada
  }

  // O token do WebDAV vai num arquivo de config 0600, nunca no argv do rclone:
  // no Linux qualquer usuario local le a linha de comando via ps//proc.
  _webdavConf(port, token) {
    const p = path.join(this.cacheDir, 'rclone-webdav.conf');
    const txt = '[tele2drive]\ntype = webdav\nurl = http://127.0.0.1:' + Number(port) + '/\nvendor = other\nbearer_token = ' + String(token) + '\n';
    fs.writeFileSync(p, txt, { mode: 0o600 });
    try { fs.chmodSync(p, 0o600); } catch {}
    return p;
  }

  hasRclone() { return fs.existsSync(this.rclonePath); }

  async mount({ letter, mountpoint, port, token, label, cacheSizeGB, comCache }) {
    if (isLinux(this.platform)) {
      if (!this.hasRclone()) throw new Error('rclone not found. Install rclone (and fuse3) to mount Tele2Drive on Linux.');
      const target = path.resolve(mountpoint || path.join(os.homedir(), 'Tele2Drive'));
      if (await this.mountCheck(target)) throw new Error(`${target} is already mounted. Unmount it first or pick another folder.`);
      // Nunca montar por cima de arquivos do usuário: a pasta tem de estar vazia.
      const existing = await fs.promises.readdir(target).catch((e) => {
        if (e.code === 'ENOENT') return null;
        throw e;
      });
      if (existing && existing.length) throw new Error(`${target} is not empty. Pick an empty folder for the Tele2Drive mount.`);
      await fs.promises.mkdir(target, { recursive: true });
      return this._mountRclone({ mountpoint: target, port, token, label, cacheSizeGB, comCache });
    }
    letter = String(letter || 'T').replace(/[^A-Za-z]/g, '').toUpperCase().slice(0, 1) || 'T';
    if (await driveExists(letter)) throw new Error(`Drive ${letter}: is already in use. Pick another one.`);
    if (this.hasRclone() && winfspInstalled()) return this._mountRclone({ letter, port, token, label, cacheSizeGB, comCache });
    if (!winfspInstalled()) this.log('WinFsp not found — using the native Windows mode (50 MB limit per file).');
    return this._mountNetUse({ letter, port });
  }

  async _mountRclone({ letter, mountpoint, port, token, label, cacheSizeGB, comCache }) {
    const linux = isLinux(this.platform);
    const target = linux ? mountpoint : `${letter}:`;
    fs.mkdirSync(this.cacheDir, { recursive: true });
    // rclone buffers uploads in a temp folder. Without --temp-dir it uses the Windows temp
    // folder on C:, which can hold gigabytes during large copies. Keep it next to the cache.
    const tmpRclone = path.join(this.cacheDir, 'tmp');
    fs.mkdirSync(tmpRclone, { recursive: true });
    const args = [
      'mount', 'tele2drive:', target,
      `--temp-dir=${tmpRclone}`,
      // Padrão: envio direto (cache desligado). A cópia do Windows vai direto para o Telegram, sem gravar
      // nada no disco local. "Com cache" (opção) guarda cópias no disco e permite editar arquivos na unidade.
      ...(comCache ? ['--vfs-cache-mode=full', `--vfs-cache-max-size=${cacheSizeGB || 10}G`, '--vfs-cache-max-age=168h', '--vfs-write-back=3s'] : ['--vfs-cache-mode=off']),
      '--vfs-read-chunk-size=16M',
      '--vfs-read-chunk-size-limit=256M',
      '--buffer-size=1M', // ícones/miniaturas leem pouco: não puxar 16 MB adiantados de cada arquivo
      '--dir-cache-time=10s',
      '--poll-interval=0',
      '--timeout=2h',
      '--contimeout=30s',
      '--low-level-retries=20',
      '--transfers=2',
      `--cache-dir=${this.cacheDir}`,
      // --volname/FileSystemName são do WinFsp; no FUSE do Linux não se aplicam.
      ...(linux ? [] : [`--volname=${label || 'Tele2Drive'}`, '-o', 'FileSystemName=Tele2Drive']),
      '--log-level=NOTICE',
      '--no-checksum',
      `--config=${this._webdavConf(port, token)}`,
    ];
    this.log('Mounting with rclone at', target, comCache ? '(with disk cache)' : '(direct upload, no disk cache)');
    const proc = spawn(this.rclonePath, args, {
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      // Belt and braces: some rclone code paths use os.TempDir() instead of --temp-dir.
      env: { ...process.env, TMPDIR: tmpRclone, TEMP: tmpRclone, TMP: tmpRclone },
    });
    this.proc = proc;
    // Registra o alvo já, para o unmount do timeout saber o que desmontar.
    if (linux) this.mountpoint = mountpoint; else this.letter = letter;
    let lastErr = '';
    // avisos normais do modo direto (o Windows tenta reservar o tamanho do arquivo antes de copiar)
    const RUIDO = /can't change size without --vfs-cache-mode|is recommended for this remote|symlinks not supported|have no hashes in common/i;
    const onData = (d) => { for (const s of d.toString().split(/\r?\n/).map((x) => x.trim()).filter(Boolean)) { if (RUIDO.test(s)) continue; lastErr = s; this.log('[rclone]', s); } };
    proc.stdout.on('data', onData);
    proc.stderr.on('data', onData);
    let exited = false;
    proc.on('exit', (code) => { exited = true; this.log('rclone exited with code', code); if (this.proc === proc) { this.proc = null; this.mode = null; this.letter = null; this.mountpoint = null; if (this.onUnexpectedExit) this.onUnexpectedExit(code); } });
    for (let i = 0; i < 60; i++) {
      if (exited) throw new Error('rclone could not mount: ' + lastErr);
      const up = linux ? await this.mountCheck(mountpoint) : await driveExists(letter);
      if (up) {
        this.mode = 'rclone';
        if (linux) { this.mountpoint = mountpoint; return { mode: 'rclone', mountpoint }; }
        this.letter = letter; return { mode: 'rclone', letter };
      }
      await sleep(500);
    }
    await this.unmount();
    throw new Error('Timed out waiting for the drive to appear. ' + lastErr);
  }

  _run(cmd, args) {
    return new Promise((resolve) => execFile(cmd, args, { windowsHide: true }, (err, stdout, stderr) => resolve({ ok: !err, out: String(stdout) + String(stderr) })));
  }

  async _mountNetUse({ letter, port }) {
    await this._run('sc', ['start', 'WebClient']);
    const r = await this._run('net', ['use', `${letter}:`, `http://127.0.0.1:${port}/`, '/persistent:no']);
    if (!r.ok) throw new Error('Native mode failed (net use): ' + r.out.trim() + '\nInstall WinFsp (winfsp.dev) for full mode.');
    this.mode = 'netuse'; this.letter = letter;
    return { mode: 'netuse', letter };
  }

  async unmount() {
    const letter = this.letter;
    const mountpoint = this.mountpoint;
    if (this.mode === 'netuse' && letter) await this._run('net', ['use', `${letter}:`, '/delete', '/y']);
    if (isLinux(this.platform) && mountpoint) {
      // Desmonta pelo FUSE primeiro (flush limpo); fusermount é o nome antigo.
      let r = await this._run('fusermount3', ['-u', mountpoint]);
      if (!r.ok) r = await this._run('fusermount', ['-u', mountpoint]);
      if (!r.ok) this.log('fusermount failed, stopping rclone directly:', r.out.trim());
    }
    if (this.proc) {
      const p = this.proc;
      this.proc = null;
      try { p.kill(); } catch {}
      if (!isLinux(this.platform)) {
        // garante que o processo saiu (o WinFsp desmonta junto)
        await this._run('taskkill', ['/PID', String(p.pid), '/T', '/F']);
      }
    }
    this.mode = null; this.letter = null; this.mountpoint = null;
  }
}

module.exports = { Mounter, winfspInstalled, freeLetters, driveExists, limparCacheAntigo, linuxMountpointMounted };
