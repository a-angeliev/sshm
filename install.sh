#!/usr/bin/env bash
# Installs sshm: CLI in ~/.local/bin, zsh integration and the GNOME extension.
# Uses symlinks: changes in this folder take effect right away (no reinstall).
# Safe to run again any time (sshm update does exactly that).
#   --quiet   only print warnings and errors
set -euo pipefail

DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BIN="$HOME/.local/bin"
EXT_UUID="sshm@local"
EXT_DIR="$HOME/.local/share/gnome-shell/extensions"
ZSHRC="$HOME/.zshrc"
SSH_CONFIG="$HOME/.ssh/config"
BASHRC="$HOME/.bashrc"
source_line() { printf '[ -f "%s" ] && source "%s"  # sshm' "$DIR/shell/sshm.$1" "$DIR/shell/sshm.$1"; }
QUIET=0
[ "${1:-}" = "--quiet" ] && QUIET=1

green() { [ "$QUIET" = 1 ] || printf '\033[32m✓\033[0m %s\n' "$*"; }
info()  { [ "$QUIET" = 1 ] || printf '\033[36m→\033[0m %s\n' "$*"; }
warn()  { printf '\033[33m!\033[0m %s\n' "$*" >&2; }
die()   { printf '\033[31m✗\033[0m %s\n' "$*" >&2; exit 1; }

# apt install that works from a terminal, from `curl | bash` and from the desktop
apt_install() {
    command -v apt-get >/dev/null || return 1
    local run
    if [ "$(id -u)" = 0 ]; then run=()
    elif command -v sudo >/dev/null && { : </dev/tty; } 2>/dev/null; then run=(sudo)
    elif command -v pkexec >/dev/null; then run=(pkexec)
    else return 1
    fi
    if [ ${#run[@]} -gt 0 ] && [ "${run[0]}" = sudo ]; then
        sudo apt-get install -y "$@" </dev/tty || { sudo apt-get update </dev/tty && sudo apt-get install -y "$@" </dev/tty; }
    else
        "${run[@]}" apt-get install -y "$@" || { "${run[@]}" apt-get update && "${run[@]}" apt-get install -y "$@"; }
    fi
}

# 0. backup of ~/.ssh/config before anything else, so it can always be restored
if [ -s "$SSH_CONFIG" ]; then
    latest=$(ls -1t "$SSH_CONFIG".backup-* 2>/dev/null | head -n 1 || true)
    if [ -n "$latest" ] && cmp -s "$SSH_CONFIG" "$latest"; then
        green "SSH config backup: unchanged since $latest"
    else
        backup="$SSH_CONFIG.backup-$(date +%Y%m%d-%H%M%S)"
        cp -p "$SSH_CONFIG" "$backup"
        chmod 600 "$backup"
        green "SSH config backup: $backup"
        info "Restore it any time with: cp \"$backup\" \"$SSH_CONFIG\""
    fi
fi

# 1. dependencies — check everything, assume nothing
command -v python3 >/dev/null || apt_install python3 || die "python3 is required (sudo apt install python3)"
python3 -c 'import sys; sys.exit(sys.version_info < (3, 8))' || die "python3 3.8 or newer is required"
python3 -c 'import curses' 2>/dev/null || warn "python3 curses module missing — the interactive picker won't work"

required=() optional=()
{ command -v ssh >/dev/null && command -v ssh-keygen >/dev/null; } || required+=(openssh-client)
python3 -c "import gi; gi.require_version('Secret','1')" 2>/dev/null || optional+=(python3-gi gir1.2-secret-1)
command -v git >/dev/null || optional+=(git)
if [ "${XDG_SESSION_TYPE:-}" = "wayland" ]; then
    command -v wl-copy >/dev/null || optional+=(wl-clipboard)
fi

if [ ${#required[@]} -gt 0 ] || [ ${#optional[@]} -gt 0 ]; then
    pkgs=("${required[@]}" "${optional[@]}")
    info "Installing missing packages: ${pkgs[*]}"
    if ! apt_install "${pkgs[@]}"; then
        [ ${#required[@]} -gt 0 ] && die "Could not install ${required[*]}. Install it manually: sudo apt install ${required[*]}"
        warn "Could not install ${optional[*]} — sshm works, but without: saved passwords / updates / clipboard."
        warn "Install later with: sudo apt install ${optional[*]}"
    fi
fi
green "Dependencies OK"

# 2. CLI
mkdir -p "$BIN"
chmod +x "$DIR/bin/sshm"
ln -sfn "$DIR/bin/sshm" "$BIN/sshm"
green "CLI: $BIN/sshm"
case ":$PATH:" in
    *":$BIN:"*) ;;
    *) [ "$QUIET" = 1 ] || warn "$BIN is not in your PATH yet — log out and back in, or add it to your shell profile." ;;
esac

# 3. shell integration: zsh and bash, each only in its own rc file
integrated=0
for sh in zsh bash; do
    rc="$ZSHRC"; [ "$sh" = bash ] && rc="$BASHRC"
    # bash: create ~/.bashrc only if bash is the login shell and there is none
    if [ ! -f "$rc" ] && [ "$sh" = bash ] && [ "$(basename "${SHELL:-}")" = bash ]; then
        touch "$rc"
    fi
    [ -f "$rc" ] || continue
    integrated=1
    if grep -qF "shell/sshm.$sh" "$rc"; then
        green "$sh integration: already present"
    else
        # back up first; ">>" only appends and follows symlinks (dotfile managers stay intact)
        if [ -s "$rc" ]; then
            rc_backup="$rc.sshm-backup-$(date +%Y%m%d-%H%M%S)"
            cp -p "$rc" "$rc_backup"
            info "Backed up ~/${rc##*/} to $rc_backup"
        fi
        # make sure our line starts on a new line even if the file has no trailing newline
        printf '\n%s\n' "$(source_line "$sh")" >> "$rc"
        green "$sh integration added to ~/${rc##*/} (alias s, Alt+S, completion)"
    fi
done
[ "$integrated" = 1 ] || info "No ~/.zshrc or ~/.bashrc — skipping Alt+S and completion. The sshm command works in any shell."

# 4. ~/.ssh
mkdir -p "$HOME/.ssh/sshm"
chmod 700 "$HOME/.ssh" "$HOME/.ssh/sshm"
[ -f "$SSH_CONFIG" ] || { touch "$SSH_CONFIG"; chmod 600 "$SSH_CONFIG"; }

# 5. GNOME extension (only on GNOME)
if command -v gnome-shell >/dev/null && command -v gsettings >/dev/null; then
    shell_major=$(gnome-shell --version 2>/dev/null | grep -oE '[0-9]+' | head -n 1 || true)
    if [ -n "$shell_major" ] && ! grep -q "\"$shell_major\"" "$DIR/gnome-extension/$EXT_UUID/metadata.json"; then
        warn "GNOME Shell $shell_major is not in the tested versions — the top bar menu may not load."
    fi
    mkdir -p "$EXT_DIR"
    ln -sfn "$DIR/gnome-extension/$EXT_UUID" "$EXT_DIR/$EXT_UUID"
    # add to the enabled extensions list (works even before re-login)
    current=$(gsettings get org.gnome.shell enabled-extensions)
    if [[ "$current" != *"$EXT_UUID"* ]]; then
        if [[ "$current" == "@as []" || "$current" == "[]" ]]; then
            gsettings set org.gnome.shell enabled-extensions "['$EXT_UUID']"
        else
            gsettings set org.gnome.shell enabled-extensions "${current%]}, '$EXT_UUID']"
        fi
    fi
    gsettings set org.gnome.shell disable-user-extensions false
    gnome-extensions enable "$EXT_UUID" 2>/dev/null || true
    green "GNOME extension: $EXT_UUID"
    if [ "${XDG_SESSION_TYPE:-}" = "wayland" ] && ! gnome-extensions info "$EXT_UUID" >/dev/null 2>&1; then
        info "On Wayland the new extension appears after you log out and back in."
    fi
else
    info "GNOME Shell not found — skipping the top bar menu. The CLI works on its own."
fi

if [ "$QUIET" = 0 ]; then
    echo
    green "Done. Open a new terminal and try: sshm add user@host"
fi
