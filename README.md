# sshm — SSH manager for Linux (GNOME)

One place for all your SSH servers: a CLI with search, one-command server onboarding
(key → upload → config) and a menu in the GNOME top bar.

**Everything lives in the standard `~/.ssh/config`.** `ssh <alias>` works without sshm too,
and servers you already have there show up automatically. Descriptions, tags and favorites are a
JSON comment above the `Host` line:

```
# sshm: {"desc": "Production web server", "tags": ["prod"], "pinned": true}
Host web-prod
    HostName 203.0.113.10
    User root
    IdentityFile ~/.ssh/sshm/web-prod_ed25519
    IdentitiesOnly yes
```

## Installation

One command on any Linux machine (Ubuntu/Debian get missing packages installed automatically):

```bash
curl -fsSL https://raw.githubusercontent.com/a-angeliev/sshm/main/get.sh | bash
```

This clones sshm into `~/.local/share/sshm` and runs `install.sh`. Or do it by hand:

```bash
git clone https://github.com/a-angeliev/sshm.git ~/.local/share/sshm
~/.local/share/sshm/install.sh     # safe to run again any time
~/.local/share/sshm/uninstall.sh   # removes sshm, leaves config/keys/passwords alone
```

The installer checks everything it needs and installs what is missing: `openssh-client` (required),
`python3` ≥ 3.8 (required), `gir1.2-secret-1` (saved passwords), `git` (updates), `wl-clipboard` (copying).
Without GNOME the top bar menu is skipped and the CLI works on its own. `sshm doctor` re-checks all of it.

## Updating

```bash
sshm update --check   # is there a new version?
sshm update           # install it
```

The top bar menu checks for updates in the background (shortly after login, then twice a day). When one is
available, a dot appears on the panel icon and the update button in the menu is highlighted; click it to update.

On Wayland the top bar menu appears after you log out and back in.

The installer first backs up your existing `~/.ssh/config` to `~/.ssh/config.backup-<date-time>`
(a new copy only if the config changed since the last one). Restore with
`cp ~/.ssh/config.backup-<date-time> ~/.ssh/config`.

## Adding a server — one command

```bash
sshm add root@203.0.113.10                       # asks for alias, description, tags, password
sshm add deploy@example.com:2222 -a web -d "Web server" -t prod,web
sshm add root@10.0.0.5 -a db -J bastion          # via a jump host
sshm add root@host -k ~/.ssh/id_ed25519          # with an existing key
```

What it does:
1. Checks that the server responds.
2. Generates a dedicated `ed25519` key in `~/.ssh/sshm/<alias>_ed25519`.
3. Asks for the password **once** and uploads the public key to `authorized_keys`.
4. Tests logging in with the key. If anything fails, it deletes the new key and leaves the config untouched.
5. Adds a `Host` block (before `Host *`, so the general settings don't shadow it). A backup is made before every change.
6. Optionally saves the password in GNOME Keyring (for `sudo` on the server).

## Connecting

| | |
|---|---|
| `sshm` or `s` | interactive search: type part of an alias/IP/description/tag, press Enter |
| **Alt+S** | the same, from anywhere in the terminal |
| `sshm web` | connects to `web`; searches if there is no exact match |
| `ssh <TAB>`, `sshm <TAB>` | completion (with descriptions in zsh) |

`s` is just a short alias for `sshm` (`s web` = `sshm web`). Alt+S, `s` and completion work in **zsh and bash**;
the installer adds one line to `~/.zshrc` and/or `~/.bashrc` (whichever exist), and each file only activates in
its own shell. In other shells (fish, …) the `sshm` command works, just without these extras.

**Your shell config is safe:**
- The installer only *appends one line* (ending in `# sshm`) to `~/.zshrc` / `~/.bashrc`, once, after backing the
  file up to `~/.zshrc.sshm-backup-<date-time>`. Symlinked dotfiles stay symlinks. Uninstall removes only that line
  (backup: `~/.zshrc.sshm-before-uninstall-<date-time>`).
- The line is guarded: if sshm is deleted, it silently does nothing. Nothing runs at shell startup.
- Nothing of yours is replaced: if you already have an `s`, your own `ssh` alias/function, or your own Alt+S
  binding, that part is skipped. To turn parts off, set any of these *before* the sshm line:
  `SSHM_NO_ALIAS=1`, `SSHM_NO_SSH_WRAPPER=1`, `SSHM_NO_KEYBIND=1`.

In the picker: `↑↓` or `Ctrl-K/N` to move, `Tab` for details, `Ctrl-Y` copies the command,
`Ctrl-P` toggles favorite ★, `Esc` quits.

**Sort order:** favorites ★ first, then by most recent use, then the rest alphabetically. Servers are
stored only in `~/.ssh/config`; when each was last used is in `~/.local/state/sshm/state.json`. Usage is
recorded for connections via `sshm`, Alt+S and the menu, plain `ssh alias` or `ssh user@IP` from zsh, and
for newly added servers. Switch with `sshm set sort alpha` (alphabetical) or `sshm set sort recent`,
or with the 🕓 button in the menu. The setting is shared and stored in `~/.config/sshm/settings.json`.

**Tag colors:** production tags are red, development tags green, all others purple, in the menu and the
terminal. Matching ignores case and catches variants: `prod`, `Prod`, `PROD`, `production`, `prd`, `live`,
`prod-eu`, `prod2`… and `dev`, `Dev`, `devel`, `develop`, `development`, `dev-api`… (but not `devops` or
`products`). Change the lists with `sshm set prod_tags prod,production,live` / `sshm set dev_tags …`,
or go back with `sshm set prod_tags default`.

## All commands

```
sshm ls [query] [-t tag] [-s]     list (-s = check which are online)
sshm info <alias>                 details: effective host/port, key, fingerprint, last used
sshm edit <alias>                 interactive edit (or --host/--port/--user/--desc/--tags/--rename/--jump)
sshm desc <alias> text…           description
sshm tag <alias> prod -old        add/remove tags
sshm pin / unpin <alias>          favorites ★
sshm pass <alias>                 copies the password (clipboard clears after 30 s)
          --set | --rm | --print
sshm status                       online check for all servers
sshm rm <alias> [--revoke]        removes the server (--revoke also removes the key from the server)
sshm doctor [--fix]               required programs, ~/.ssh permissions, missing keys, duplicate aliases
sshm export [file]                archive with config + keys (for a new machine)
sshm import <file>                restore
sshm set                          settings: sort order, which tags count as prod/dev
sshm update [--check]             update sshm from GitHub
```

## Top bar menu

An icon at the top right. Clicking it opens a search box (focused right away; Enter connects to the first result)
and the server list with status (🟢 online / 🔴 unreachable / 🟡 via proxy), tags and description.
Right-click a server for its menu (for now: **Pin to top** / **Unpin**; ★ favorites stay at the top). Each server has buttons to copy `ssh <alias>`, the full command without an alias (`ssh user@host -p port`)
and the password (if saved). Hover a button for 1 second to see what it does.
At the top are the buttons for sort order, updates, status check, opening `~/.ssh/config`, **+** for a new server and ⚙ settings.
Clicking a server opens a new terminal window connected to it (which terminal: see Settings).

The menu reads from `sshm ls --json`, so the CLI and the menu always show the same thing.

## Settings

Click ⚙ in the menu (or open the Extensions app → SSH Manager → Settings):

- **Terminal**: which terminal app opens connections from the menu. *System default* by default; every
  installed terminal is detected (Ptyxis, GNOME Terminal, Console, Konsole, kitty, Alacritty, WezTerm, Ghostty,
  foot, Xfce Terminal, Terminator, Tilix, XTerm). Your system-wide default is not changed.
- **When the connection ends**: close the window, or stay open in a local shell (your login shell, bash, zsh, fish).
- **Sort order** and the **prod/dev tag lists**.

The same settings from the terminal: `sshm set`, `sshm terminals`, `sshm set terminal xterm`,
`sshm set after_disconnect shell`. `sshm open <alias>` opens a server in a new window exactly like the menu does.

## Security

- Passwords are only in GNOME Keyring (encrypted, unlocked by your login).
- During `add` the password is passed to ssh via `SSH_ASKPASS` (no `sshpass`) and never written anywhere.
- A new host is accepted automatically on first connect (`StrictHostKeyChecking=accept-new`),
  but a changed key on a known server is refused.
- Config backups: `~/.local/state/sshm/backups/` (the last 30).
- `sshm export` contains private keys — keep the archive somewhere safe.

## Layout

```
bin/sshm                          CLI (Python 3, no external packages except libsecret for passwords)
shell/sshm.zsh, shell/sshm.bash   completion, Alt+S, alias s, ssh usage tracking
gnome-extension/sshm@local/       the GNOME Shell 47–51 extension
get.sh                            one-line installer (clone + install.sh)
install.sh / uninstall.sh
```
