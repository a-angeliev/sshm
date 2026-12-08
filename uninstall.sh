#!/usr/bin/env bash
# Removes sshm. Does NOT touch ~/.ssh/config, the keys in ~/.ssh/sshm or keyring passwords.
set -euo pipefail
EXT_UUID="sshm@local"

gnome-extensions disable "$EXT_UUID" 2>/dev/null || true
rm -f "$HOME/.local/share/gnome-shell/extensions/$EXT_UUID"
rm -f "$HOME/.local/bin/sshm"
# remove only our own line (it ends with "# sshm"); back up first; keep symlinks
for rc in "$HOME/.zshrc" "$HOME/.bashrc"; do
    [ -f "$rc" ] || continue
    grep -q 'shell/sshm\.\(zsh\|bash\).*# sshm$' "$rc" || continue
    backup="$rc.sshm-before-uninstall-$(date +%Y%m%d-%H%M%S)"
    cp -p "$rc" "$backup"
    sed -i --follow-symlinks '/shell\/sshm\.\(zsh\|bash\).*# sshm$/d' "$rc"
    echo "✓ Removed the sshm line from ~/${rc##*/} (backup: $backup)"
done
echo "✓ sshm removed. Your servers stay in ~/.ssh/config, keys in ~/.ssh/sshm."
