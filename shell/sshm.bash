# sshm — bash integration (sourced from ~/.bashrc)
#   s            → short alias for sshm
#   Alt+S        → opens the server picker from anywhere in the terminal
#   sshm <TAB>   → commands and aliases
#   ssh          → records which server was used (for the "recently used" sort)

# Only for interactive bash; never interferes with zsh or scripts.
[ -n "${BASH_VERSION:-}" ] || return 0
case $- in *i*) ;; *) return 0 ;; esac

alias s='sshm'

# ssh: record usage in the background, then run the real ssh unchanged.
ssh() {
  ( command sshm _touch "$@" >/dev/null 2>&1 & )
  command ssh "$@"
}

# --- completion ---------------------------------------------------------------
_sshm_complete() {
  local cur=${COMP_WORDS[COMP_CWORD]}
  local commands="add ls info connect edit desc tag pin unpin rm pass status doctor export import set update"
  local hosts
  hosts=$(command sshm ls --names 2>/dev/null)
  if [ "$COMP_CWORD" -eq 1 ]; then
    mapfile -t COMPREPLY < <(compgen -W "$hosts $commands" -- "$cur")
  elif [ "$COMP_CWORD" -eq 2 ]; then
    case ${COMP_WORDS[1]} in
      info|connect|c|edit|desc|tag|pin|unpin|rm|remove|pass|status)
        mapfile -t COMPREPLY < <(compgen -W "$hosts" -- "$cur") ;;
      set)
        mapfile -t COMPREPLY < <(compgen -W "sort" -- "$cur") ;;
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
bind -x '"\C-x\C-s\C-p": _sshm_pick'
bind '"\es": "\C-x\C-s\C-p\C-x\C-s\C-r"'
