#!/usr/bin/env bash
# sshm one-line installer:
#   curl -fsSL https://raw.githubusercontent.com/a-angeliev/sshm/main/get.sh | bash
#
# Clones (or updates) sshm into ~/.local/share/sshm and runs install.sh.
# Overrides: SSHM_DIR=/path  SSHM_REPO=https://...  SSHM_BRANCH=main
set -euo pipefail

# Everything is inside main(), so a partially downloaded script never runs half-way.
main() {
    local repo="${SSHM_REPO:-https://github.com/a-angeliev/sshm.git}"
    local dest="${SSHM_DIR:-$HOME/.local/share/sshm}"
    local branch="${SSHM_BRANCH:-main}"

    say()  { printf '\033[36m→\033[0m %s\n' "$*"; }
    die()  { printf '\033[31m✗\033[0m %s\n' "$*" >&2; exit 1; }

    apt_install() {
        command -v apt-get >/dev/null || return 1
        if [ "$(id -u)" = 0 ]; then apt-get install -y "$@" || { apt-get update && apt-get install -y "$@"; }
        elif command -v sudo >/dev/null && { : </dev/tty; } 2>/dev/null; then
            sudo apt-get install -y "$@" </dev/tty || { sudo apt-get update </dev/tty && sudo apt-get install -y "$@" </dev/tty; }
        elif command -v pkexec >/dev/null; then
            pkexec apt-get install -y "$@" || { pkexec apt-get update && pkexec apt-get install -y "$@"; }
        else return 1
        fi
    }

    [ "$(uname -s)" = Linux ] || die "sshm supports Linux only."

    for tool in git python3; do
        if ! command -v "$tool" >/dev/null; then
            say "Installing $tool…"
            apt_install "$tool" || die "$tool is required. Install it (e.g. sudo apt install $tool) and run this again."
        fi
    done

    if [ -d "$dest/.git" ]; then
        say "Updating $dest"
        git -C "$dest" pull --ff-only --quiet || die "Could not update $dest (local changes?)."
    elif [ -e "$dest" ] && [ -n "$(ls -A "$dest" 2>/dev/null)" ]; then
        die "$dest exists and is not an sshm checkout. Remove it or set SSHM_DIR."
    else
        say "Downloading sshm into $dest"
        mkdir -p "$(dirname "$dest")"
        git clone --quiet --branch "$branch" "$repo" "$dest" || die "git clone failed ($repo)."
    fi

    bash "$dest/install.sh"
}

main "$@"
