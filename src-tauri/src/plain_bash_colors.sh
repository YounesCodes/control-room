export -n PROMPT_COMMAND
if [ -z "${NO_COLOR-}" ]; then
  case "$PS1" in
  *"\\e["* | *"\\E["* | *"\\033["* | *"\\x1b["* | *"$(printf "\\033[")"* | *"\$("* | *"\`"*) ;;
  *) PS1="\\[\\e[32m\\]$PS1\\[\\e[0m\\]" ;;
  esac
  if [ "$(type -t ls)" = file ] && ls --color=auto -d / >/dev/null 2>&1; then
    alias ls="ls --color=auto"
  fi
fi
if [ "${#PROMPT_COMMAND[@]}" = 1 ] && [ "$PROMPT_COMMAND" = "$CONTROL_ROOM_COLOR_HOOK" ]; then
  if [ -e /etc/redhat-release ]; then
    PROMPT_COMMAND="printf \"\\033]0;%s@%s:%s\\007\" \"\$USER\" \"\${HOSTNAME%%.*}\" \"\${PWD/#\$HOME/\\~}\""
  else
    unset PROMPT_COMMAND
  fi
fi
unset CONTROL_ROOM_COLORS CONTROL_ROOM_COLOR_HOOK
