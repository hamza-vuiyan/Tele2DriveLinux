<p align="center">
  <img src="assets/icon.png" width="128" alt="Tele2Drive icon">
</p>

<h1 align="center">Tele2Drive</h1>

<p align="center">
  <b>Turn Telegram into an unlimited drive on Linux.</b><br>
  A folder in your file manager (default <code>~/Tele2Drive</code>) with everything stored in a private channel of your own Telegram account.
</p>

<p align="center">
  <img src="https://img.shields.io/badge/version-0.11.1%20beta-2AABEE?style=for-the-badge" alt="Version 0.11.1 beta">
  <img src="https://img.shields.io/badge/Linux-Debian%20%7C%20Ubuntu-FCC624?style=for-the-badge&logo=linux&logoColor=black" alt="Linux Debian Ubuntu">
  <img src="https://img.shields.io/badge/UI-English-3DFF9A?style=for-the-badge" alt="English UI">
</p>

> [!IMPORTANT]
> **This is the Linux fork of Tele2Drive.** Tele2Drive is an unofficial English fork of
> [Xerife TeleDisco](https://github.com/XerifeTech-code/xerife-teledisco) by **Xerife Tech**
> (English fork by dimzfrantic); this repository ports it to Linux. All credit for the
> original program goes to Xerife Tech. Not affiliated with Xerife Tech or with Telegram.
> For the Windows version, see [dimzfrantic/Tele2Drive](https://github.com/dimzfrantic/Tele2Drive).

> [!WARNING]
> **Beta: test it with files you can afford to lose.** The program may still have bugs nobody has
> found yet. Do not put family photos, personal documents or the only copy of anything in here.
> Keep anything irreplaceable somewhere else too.

---

## What it is

Tele2Drive mounts Telegram as a **folder** on Linux (rclone + FUSE). After signing in, the
folder (default `~/Tele2Drive`) behaves like a normal drive: you copy, open, rename and delete files normally.
Behind the scenes each file becomes a message in a private channel named **Tele2Drive**, created
automatically in your own account.

Telegram does not limit how much you store in total, only the size of a single file (2 GB).
Tele2Drive splits larger files into parts automatically, so from your side it is **unlimited
space with no file-size limit**.

## Download

### Linux (Debian/Ubuntu, amd64, beta)

Download the latest `.deb` from the
[releases page](https://github.com/hamza-vuiyan/Tele2DriveLinux/releases/latest), then:

```bash
sudo apt install ./tele2drive_*_amd64.deb
```

`apt` pulls the dependencies (`rclone` and `fuse3` for the FUSE mount, plus the usual
Electron libraries). Launch **Tele2Drive** from your app menu or run `tele2drive`.
Uninstall with `sudo apt remove tele2drive` — your files stay in Telegram either way.

The Linux build ships **without a Telegram app key**: on first run you paste your own
`api_id`/`api_hash` from [my.telegram.org](https://my.telegram.org)
(*API development tools*) — see [Telegram app key](#telegram-app-key-api_id--api_hash) below.
After signing in, the drive mounts as a folder (default `~/Tele2Drive`).
Requirements: Debian/Ubuntu (amd64) and a Telegram account. Same beta warning applies:
only use it with files you have a copy of somewhere else.

Build it yourself instead:

```bash
git clone https://github.com/hamza-vuiyan/Tele2DriveLinux.git
cd Tele2DriveLinux
npm install
npm run dist:deb   # produces dist/tele2drive_<version>_amd64.deb
```

### Windows

The Windows version (drive letter in File Explorer, WinFsp) is maintained at
[dimzfrantic/Tele2Drive](https://github.com/dimzfrantic/Tele2Drive) — download it from
that repository's releases.

## Features

- **Easy sign-in:** QR code (default) or phone number, with two-step verification support.
- **Saved login:** signs in by itself on start and after a reboot; without internet it keeps
  retrying instead of losing the session.
- **Drive as a folder:** mounts at `~/Tele2Drive` by default (changeable in the app) via
  rclone + FUSE, automatically after sign-in. Open it in your file manager like any folder.
- **Direct upload, no filling your disk:** files copied to the folder go straight to Telegram with
  no temporary copy and no disk cache. It can be slower, but it uses no local space. If you prefer
  the fast copy (and direct editing of files), turn on **Options › Cache on disk** and pick the
  cache size and folder.
- **Optional encryption:** enable it in Options and every file is encrypted on your computer
  (AES-256) before it goes to Telegram. Only a scrambled file with a random name remains there —
  nobody can open it, not even Telegram itself. It only opens through Tele2Drive, with your
  account and your password. Off by default.
- **Sync schedule:** every 5 minutes up to once a day, or daily at a time you choose.
- **Files of any size:** split into parts of up to 2 GB without you noticing.
- **Move, rename and copy without re-uploading anything:** only the index changes.
- **Import what is already in Telegram:** pull files from Saved Messages, groups and channels,
  organised into Photos, Videos, Music, Documents, Programs, Archives and Other, using no extra
  space.
- **Folders = private channels:** each folder created in the drive becomes a private channel, and
  each private channel created on your phone becomes a folder. Works both ways, renaming included.
- **Several computers:** sign in with the same account on another computer and the drive looks the
  same; changes are merged instead of one computer overwriting the other.
- **Preview cache:** a load cache (size of your choice) so reopening files, icons and thumbnails
  does not re-download from Telegram every time. (The Windows thumbnail pre-loader does not run
  on Linux; your file manager generates thumbnails on demand.)
- **System tray and autostart:** closing the window does not unmount anything; the app keeps
  running quietly, and can start with your desktop session (Options).
- **Update notice:** the app periodically asks GitHub whether a newer release of this fork exists
  and shows a banner with a link to it. Nothing is downloaded or installed automatically.
- **Log file** (`registro.log` inside the data folder, `~/.config/Tele2Drive/dados/`) for
  troubleshooting.

## How it works

```
File manager ──► ~/Tele2Drive (FUSE via rclone; direct upload, no disk cache)
                          │ WebDAV on 127.0.0.1 (random port + token)
                          ▼
                 built-in server (src/webdav.js)
                   │ index: folders/files → messages   (src/index-store.js)
                   ▼
                 Telegram — private channel "Tele2Drive"   (src/telegram.js, GramJS/MTProto)
```

- Every file becomes a message (document) in the private channel; anything above 1.9 GB is split
  into parts.
- **Streaming upload:** the bytes you copy are sent to Telegram in 512 KB chunks, several at
  a time, with no temporary file. A file only enters the index after Telegram confirms it.
- **Encryption (optional):** AES-256-CTR per file with a random master key. The index only holds
  that key "wrapped" by your password (scrypt + AES-256-GCM); on this computer it is protected by
  your desktop keyring through Electron's `safeStorage` (with a local encrypted fallback if no
  keyring is available). CTR mode allows opening any slice (video, thumbnail) without downloading
  the whole file; note CTR provides confidentiality, not tamper detection.
- The **index** lives in `~/.config/Tele2Drive/dados/indice.json` and also in the channel (a
  pinned message). On a new computer the app finds the channel and restores the index; with two
  computers the indexes are merged three-way.
- Reads happen on demand: opening a video does not download the whole file. For icons and
  thumbnails only the start of the file is read.
- The local server only accepts connections from `127.0.0.1` with a token regenerated on every
  mount; the token is passed to rclone through a `0600` config file, never on its command line.

## Telegram app key (api_id / api_hash)

Tele2Drive talks to the **official Telegram API** through [GramJS](https://github.com/gram-js/gramjs),
the same public API Telegram offers to developers who build their own clients. To use it, an
application has to be registered at [my.telegram.org](https://my.telegram.org) (*API development
tools*), which hands out two values:

| Value | What it is |
|---|---|
| `api_id` | number that identifies the application to Telegram |
| `api_hash` | secret code that goes with the `api_id` |

The Linux build ships **without an embedded key**: on first run (or later under
*Options › Telegram app key*) you paste your own `api_id` and `api_hash`. The hash is stored in
`config.json` (mode `0600`) encrypted through Electron's `safeStorage` — your desktop keyring
(gnome-keyring/kwallet) when available, otherwise a local AES-256-GCM fallback — and is never
shown again after saving. Changing the key signs you out, because the session belongs to the
old `api_id`.

**Why the key is not in this repository:** the API terms require every developer to keep their
`api_hash` secret. If it were public, anyone could use it in other programs, and abuse could get
the key blocked. `src/chave-api.dat` is therefore gitignored, and so is `.apikey.txt`; the Linux
package explicitly excludes it. If you build from source for personal use, you may embed your own
key with:

```bash
node build/definir-chave.js <api_id> <api_hash>
```

Never use the keys of official Telegram clients (Android, iPhone, Desktop): it is against the terms
and can get accounts blocked.

> Tele2Drive uses the official API but is not made by or affiliated with Telegram.

## FAQ

**Is it official? Is it safe for my account?** It uses the official Telegram API with your own key,
registered at Telegram's developer portal. It is not a Telegram app, but it connects the way
Telegram allows and documents.

**Is it free?** Yes. The space comes from your own Telegram account, which is free. No Premium
needed.

**Can anyone else see my files?** No. They live in private channels of your account with no public
link. The program has no server of its own. (With encryption off, anyone who gets into your
Telegram account can read them — turn encryption on for sensitive files.)

**If I uninstall it, do I lose my files?** No. Everything stays in your Telegram; install it again,
sign in with the same account and the drive comes back.

**What is it not good for?** Files that change all the time (databases, an installed game). Use it
to store and read: photos, videos, documents, installers, courses and backups.

**Why does copying feel slower?** The copy goes **straight** to Telegram without passing through a
disk cache, so the progress bar moves at the real upload speed. If you prefer the fast copy,
choose **Options › Cache on disk**.

**What if I forget the encryption password?** Encrypted files cannot be recovered by anyone.
That is why it is optional and off by default. Write the password down somewhere safe.

**What do I need installed?** The `.deb` pulls in `rclone` and `fuse3` automatically; they provide
the FUSE mount. There is no WinFsp or drive letter on Linux, and no 50 MB limited mode.

**Which distributions are supported?** Debian/Ubuntu (amd64) via the `.deb`. Other distributions
can build from source; Fedora/Arch packages are not provided yet.

## Build from source

Requires **Node.js 20+**, plus `rclone` and `fuse3` at runtime
(`sudo apt install rclone fuse3`).

```bash
git clone https://github.com/hamza-vuiyan/Tele2DriveLinux.git
cd Tele2DriveLinux
npm install
npm start          # run in development mode
npm run dist:deb   # build dist/tele2drive_<version>_amd64.deb
```

On first run, paste your own `api_id`/`api_hash` from
[my.telegram.org](https://my.telegram.org) → *API development tools* (see
[Telegram app key](#telegram-app-key-api_id--api_hash) above). No vendor binaries are needed on
Linux: the app uses the system `rclone`.

Tests (offline suites; `test/test-icones.js` and `test/test-drive.js` are Windows-only):

```bash
node test/test-mount-linux.js
node test/test-engine-linux.js
node test/test-sync.js
node test/test-pastas.js
node test/test-envio-cifra.js
node test/test-login-cache.js
node test/test-parent-folder.js
node test/test-atualizacao.js
```

Helper scripts:

| Command | What it does |
|---|---|
| `node build/check-wiring.js` | every element id used by the renderer exists in the HTML |
| `node build/verify-login-flow.js` | drives the login screen in Electron |
| `node build/verify-update-banner.js` | drives the update banner in Electron |
| `python3 build/gerar-icone-tele2drive.py` | regenerates `assets/icon.png` and `assets/icon.ico` |

Build notes and known limitations from the upstream Windows fork are in
[PROJECT-NOTES.md](PROJECT-NOTES.md). The Windows build scripts (`dist:personal`, `dist:public`)
remain in `package.json` for the Windows version; see
[dimzfrantic/Tele2Drive](https://github.com/dimzfrantic/Tele2Drive).

## Project structure

| Folder / file | What it is |
|---|---|
| `main.js`, `preload.js` | Electron main process, tray, autostart and the safe bridge to the UI |
| `renderer/` | interface (HTML, CSS, JS) |
| `src/engine.js` | ties everything together: login, index, server, mount, sync |
| `src/telegram.js` | Telegram connection (GramJS), chunked upload/download, preview cache |
| `src/webdav.js` | local WebDAV server the drive talks to |
| `src/index-store.js` | index of folders and files |
| `src/mount.js` | mounting with rclone: FUSE folder on Linux, WinFsp drive letter on Windows |
| `src/sync.js`, `src/pastas.js` | conversation sync and folders = private channels |
| `src/previas.js` | preview/load cache |
| `src/miniaturas.js` | Windows-only icon/thumbnail pre-loader (disabled on Linux) |
| `src/cifra.js` | optional file encryption (password key vault, AES-256) |
| `src/chave-api.js` | reads the optional embedded Telegram app key |
| `test/` | automated tests, including Linux mount/engine suites |
| `build/` | icon generator, key writer, verification helpers |

Important code rule: never use `fs.*Sync` on the mounted folder inside the main process. It serves
the drive's files itself, and a synchronous call freezes everything. Use `fs.promises`.

## Security and privacy

- **Everyone uses their own account.** Channel, index and session stay on the machine and account
  of whoever is using it.
- **Session and secrets encrypted at rest** through Electron's `safeStorage` (desktop keyring when
  available; local AES-256-GCM fallback otherwise), config files mode `0600`, with a backup copy
  of the config. Lost the computer? End the session on your phone under Settings › Devices.
- **Optional file encryption** with your own password: not even Telegram can open the contents.
  Off by default; AES-256-CTR gives confidentiality, not tamper detection.
- **The program never asks for your account password**, only the Telegram code or the two-step
  password if you have one.
- **No telemetry**, no third-party server in the middle: your computer talks straight to Telegram.
  The only other network check is asking GitHub whether a newer release of this fork exists.
- **Beta:** Tele2Drive is still being tested. Do not use it as the only place for important files.
  Telegram was not designed as a backup service either: keep a copy of anything irreplaceable in
  more than one place.

## License and credits

Free to use personally and at work; see [LICENSE](LICENSE) (English) and the original
[LICENCA.txt](LICENCA.txt) (Portuguese, authoritative). Not affiliated with Telegram.

Original program **Xerife TeleDisco** © 2026 **Xerife Tech** ·
[youtube.com/@xerifetech](https://www.youtube.com/@xerifetech) ·
[github.com/XerifeTech-code/xerife-teledisco](https://github.com/XerifeTech-code/xerife-teledisco)

English fork and rebrand: **dimzfrantic**. Linux port: this repository.

Built with [Electron](https://www.electronjs.org/), [GramJS](https://github.com/gram-js/gramjs)
(MIT) and [rclone](https://rclone.org/) (MIT). The Windows version also uses
[WinFsp](https://winfsp.dev/) (GPLv3 with FLOSS exception; see `vendor/LICENSE-winfsp.txt`).
