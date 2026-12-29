if command -v bash >/dev/null 2>&1; then
  unset CONTROL_ROOM_SH_ENV
  exec bash
fi
unset PROMPT_COMMAND
if [ -r /dev/fd ]; then
  CONTROL_ROOM_ENV=$ENV
  ENV=/dev/fd/3
  export CONTROL_ROOM_ENV ENV
  exec sh -i 3<<CONTROL_ROOM_END
$CONTROL_ROOM_SH_ENV
$CONTROL_ROOM_COLORS
unset CONTROL_ROOM_SH_ENV
CONTROL_ROOM_END
fi
exec sh
