CONTROL_ROOM_COLORS='@PROMPT@'
case "${control_room_shell##*/}" in
bash)
  export CONTROL_ROOM_COLORS CONTROL_ROOM_COLOR_HOOK='@HOOK@' PROMPT_COMMAND='@HOOK@'
  ;;
zsh)
  if control_room_dir=$(mktemp -d 2>/dev/null) && printf '%s\n' '@ZSHENV@' >"$control_room_dir/.zshenv"; then
    export CONTROL_ROOM_ZDOTDIR="${ZDOTDIR-}" ZDOTDIR="$control_room_dir"
  fi
  ;;
sh | ash | dash)
  if [ -r /dev/fd ]; then
    export CONTROL_ROOM_ENV="${ENV-}" ENV=/dev/fd/3
    exec 3<<CONTROL_ROOM_END
@SH_ENV@
$CONTROL_ROOM_COLORS
CONTROL_ROOM_END
  fi
  ;;
esac
