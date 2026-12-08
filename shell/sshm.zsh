# sshm — zsh integration (sourced from ~/.zshrc)
#   s            → short alias for sshm
#   Alt+S        → opens the server picker from anywhere in the terminal
#   sshm <TAB>   → aliases with descriptions
#   ssh <TAB>    → shows the descriptions too
#
# Safe by design: it never replaces anything you defined yourself. If you already
# have an `s`, an `ssh` alias/function or your own Alt+S binding, that part is
# skipped. Opt out of parts by setting these BEFORE the line that sources this file:
#   SSHM_NO_ALIAS=1  SSHM_NO_SSH_WRAPPER=1  SSHM_NO_KEYBIND=1

# Only for zsh; never interferes with bash.
[ -n "${ZSH_VERSION:-}" ] || return 0

# s → sshm, unless "s" is already taken
if [[ -z ${SSHM_NO_ALIAS:-} ]] && { [[ ${aliases[s]-} == sshm ]] || ! (( $+aliases[s] || $+functions[s] || $+commands[s] || $+builtins[s] )); }; then
  alias s='sshm'
fi

# ssh: records which server was used (for the "recently used" sort order).
# Runs in the background, doesn't slow the connection; scp/rsync/git are unaffected.
# Skipped if you already have your own ssh alias or function.
# (`function ssh` syntax: immune to alias expansion, so it can never cause a parse error.)
if [[ -z ${SSHM_NO_SSH_WRAPPER:-} ]] && ! (( $+aliases[ssh] )) && { ! (( $+functions[ssh] )) || [[ -n ${_SSHM_SSH_WRAPPER-} ]]; }; then
  _SSHM_SSH_WRAPPER=1
  function ssh {
    command sshm _touch "$@" &>/dev/null &!
    command ssh "$@"
  }
fi

# --- completion ---------------------------------------------------------------
_sshm_hosts() {
  local -a hosts
  hosts=("${(@f)$(command sshm _complete 2>/dev/null)}")
  [[ -n "$hosts" ]] && _describe -t sshm-hosts 'server' hosts
}

_sshm() {
  local -a cmds
  cmds=(
    'add:new server (key + upload + config)'
    'ls:list servers'
    'info:server details'
    'connect:connect to a server'
    'open:open a server in a new terminal window'
    'terminals:installed terminals and shells'
    'edit:edit a server'
    'desc:set description'
    'tag:tags'
    'pin:add to favorites'
    'unpin:remove from favorites'
    'rm:remove a server'
    'pass:password from keyring'
    'status:which are online'
    'export:archive for a new machine'
    'import:restore from archive'
    'set:settings (sort, terminal, tag colors)'
    'update:update sshm from GitHub'
    'doctor:check programs, permissions and config'
  )
  if (( CURRENT == 2 )); then
    _sshm_hosts
    _describe -t commands 'command' cmds
  elif (( CURRENT == 3 )) && [[ ${words[2]} == (info|connect|c|open|edit|desc|tag|pin|unpin|rm|remove|pass|status) ]]; then
    _sshm_hosts
  else
    _files
  fi
}

# ssh/scp/sftp: show the sshm descriptions too, plus the standard completion
_sshm_ssh_wrap() {
  if [[ $words[CURRENT] != -* && $words[CURRENT] != */* ]]; then
    _sshm_hosts
  fi
  _ssh "$@"
}

if (( $+functions[compdef] )); then
  compdef _sshm sshm s
  compdef _sshm_ssh_wrap ssh
fi

# --- Alt+S: picker -------------------------------------------------------------
_sshm_widget() {
  local alias
  alias=$(command sshm pick --print </dev/tty)
  zle reset-prompt
  if [[ -n $alias ]]; then
    BUFFER="sshm $alias"
    zle accept-line
  fi
}
zle -N _sshm_widget
# only take Alt+S if it still has the zsh default (spell-word) or is free
if [[ -z ${SSHM_NO_KEYBIND:-} ]]; then
  _sshm_cur=$(bindkey '^[s' 2>/dev/null)
  _sshm_cur=${_sshm_cur##* }
  if [[ -z $_sshm_cur || $_sshm_cur == (spell-word|undefined-key|_sshm_widget) ]]; then
    bindkey '^[s' _sshm_widget
  fi
  unset _sshm_cur
fi
