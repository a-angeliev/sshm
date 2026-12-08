# sshm — bash integration (sourced from ~/.bashrc)
#   s            → short alias for sshm
#   Alt+S        → opens the server picker from anywhere in the terminal
#   sshm <TAB>   → commands and aliases
#   ssh          → records which server was used (for the "recently used" sort)
#
# Safe by design: it never replaces anything you defined yourself. If you already
# have an `s`, an `ssh` alias/function or your own Alt+S binding, that part is
# skipped. Opt out of parts by setting these BEFORE the line that sources this file:
#   SSHM_NO_ALIAS=1  SSHM_NO_SSH_WRAPPER=1  SSHM_NO_KEYBIND=1

# Only for interactive bash; never interferes with zsh or scripts.
[ -n "${BASH_VERSION:-}" ] || return 0
case $- in *i*) ;; *) return 0 ;; esac

# s → sshm, unless "s" is already taken
if [ -z "${SSHM_NO_ALIAS:-}" ]; then
  if [ "$(alias s 2>/dev/null)" = "alias s='sshm'" ] || ! type s >/dev/null 2>&1; then
    alias s='sshm'
  fi
fi

# ssh: record usage in the background, then run the real ssh unchanged.
# Skipped if you already have your own ssh alias or function.
# (`function ssh` syntax: immune to alias expansion, so it can never cause a parse error.)
if [ -z "${SSHM_NO_SSH_WRAPPER:-}" ] && ! alias ssh >/dev/null 2>&1 \
   && { ! declare -F ssh >/dev/null || [ -n "${_SSHM_SSH_WRAPPER:-}" ]; }; then
  _SSHM_SSH_WRAPPER=1
  function ssh {
    ( command sshm _touch "$@" >/dev/null 2>&1 & )
    command ssh "$@"
  }
fi

# --- completion ---------------------------------------------------------------
_sshm_complete() {
  local cur=${COMP_WORDS[COMP_CWORD]}
  local commands="add ls info connect open edit desc tag pin unpin rm pass status doctor export import set update terminals"
  local hosts
  hosts=$(command sshm ls --names 2>/dev/null)
  if [ "$COMP_CWORD" -eq 1 ]; then
    mapfile -t COMPREPLY < <(compgen -W "$hosts $commands" -- "$cur")
  elif [ "$COMP_CWORD" -eq 2 ]; then
    case ${COMP_WORDS[1]} in
      info|connect|c|open|edit|desc|tag|pin|unpin|rm|remove|pass|status)
        mapfile -t COMPREPLY < <(compgen -W "$hosts" -- "$cur") ;;
      set)
        mapfile -t COMPREPLY < <(compgen -W "sort terminal after_disconnect prod_tags dev_tags" -- "$cur") ;;
      export|import)
        mapfile -t COMPREPLY < <(compgen -f -- "$cur") ;;
    esac
  elif [ "$COMP_CWORD" -eq 3 ] && [ "${COMP_WORDS[1]}" = set ]; then
    mapfile -t COMPREPLY < <(compgen -W "recent alpha" -- "$cur")
  fi
}
complete -F _sshm_complete sshm s

# --- Alt+S: picker ------------------------------------------------------------
# Readline can't decide "run or not" by itself, so the picker re-binds a helper
# key: after a pick it means Enter (run "sshm <alias>"), after Esc it does nothing
# and whatever you had typed stays on the line.
_sshm_pick() {
  local alias
  alias=$(command sshm pick --print </dev/tty)
  if [ -n "$alias" ]; then
    READLINE_LINE="sshm $alias"
    READLINE_POINT=${#READLINE_LINE}
    bind '"\C-x\C-s\C-r": accept-line'
  else
    bind '"\C-x\C-s\C-r": redraw-current-line'
  fi
}
# only take Alt+S if it is free (it is in default bash) or already ours
if [ -z "${SSHM_NO_KEYBIND:-}" ]; then
  _sshm_cur=$({ bind -p; bind -s; bind -X; } 2>/dev/null | grep -F '"\es"' || true)
  if [ -z "$_sshm_cur" ] || [[ $_sshm_cur == *'\C-x\C-s\C-p'* ]]; then
    bind -x '"\C-x\C-s\C-p": _sshm_pick'
    bind '"\es": "\C-x\C-s\C-p\C-x\C-s\C-r"'
  fi
  unset _sshm_cur
fi
