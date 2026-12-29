if [ -z "${NO_COLOR-}" ]; then
  case "$PS1" in
  *"\\e["* | *"\\E["* | *"\\033["* | *"\\x1b["* | *"$(printf "\\033[")"* | *"\$("* | *"\`"*) ;;
  *)
    case "${BASH_VERSION:+\\}$PS1" in
    *\\*) PS1="\\[\\e[32m\\]$PS1\\[\\e[0m\\]" ;;
    *) PS1="$(printf "\\033[32m")$PS1$(printf "\\033[0m")" ;;
    esac
    ;;
  esac
  case "$(command -v ls)" in
  /*) ls --color=auto -d / >/dev/null 2>&1 && alias ls="ls --color=auto" ;;
  esac
fi
if [ -n "${BASH_VERSION-}" ]; then
  export -n PROMPT_COMMAND
  if [ "${#PROMPT_COMMAND[@]}" = 1 ] && [ "$PROMPT_COMMAND" = "${CONTROL_ROOM_COLOR_HOOK-}" ]; then
    if [ -e /etc/redhat-release ]; then
      PROMPT_COMMAND="printf \"\\033]0;%s@%s:%s\\007\" \"\$USER\" \"\${HOSTNAME%%.*}\" \"\${PWD/#\$HOME/\\~}\""
    else
      unset PROMPT_COMMAND
    fi
  fi
fi
unset CONTROL_ROOM_COLORS CONTROL_ROOM_COLOR_HOOK
