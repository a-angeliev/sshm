# sshm — zsh integration (sourced from ~/.zshrc)
#   s            → short alias for sshm
#   Alt+S        → opens the server picker from anywhere in the terminal
#   sshm <TAB>   → aliases with descriptions
#   ssh <TAB>    → shows the descriptions too

# Only for zsh; never interferes with bash.
[ -n "${ZSH_VERSION:-}" ] || return 0

alias s='sshm'

# ssh: records which server was used (for the "recently used" sort order).
# Runs in the background, doesn't slow the connection; scp/rsync/git are unaffected.
ssh() {
  command sshm _touch "$@" &>/dev/null &!
  command ssh "$@"
}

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
    'set:settings (sort order)'
    'update:update sshm from GitHub'
    'doctor:check programs, permissions and config'
  )
  if (( CURRENT == 2 )); then
    _sshm_hosts
    _describe -t commands 'command' cmds
  elif (( CURRENT == 3 )) && [[ ${words[2]} == (info|connect|c|edit|desc|tag|pin|unpin|rm|remove|pass|status) ]]; then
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
bindkey '^[s' _sshm_widget
