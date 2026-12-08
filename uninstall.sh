#!/usr/bin/env bash
# Removes sshm. Does NOT touch ~/.ssh/config, the keys in ~/.ssh/sshm or keyring passwords.
set -euo pipefail
EXT_UUID="sshm@local"

gnome-extensions disable "$EXT_UUID" 2>/dev/null || true
rm -f "$HOME/.local/share/gnome-shell/extensions/$EXT_UUID"
rm -f "$HOME/.local/bin/sshm"
for rc in "$HOME/.zshrc" "$HOME/.bashrc"; do
    [ -f "$rc" ] && sed -i '/shell\/sshm\.\(zsh\|bash\).*# sshm$/d' "$rc"
done
echo "✓ sshm removed. Your servers stay in ~/.ssh/config, keys in ~/.ssh/sshm."
