exec 3<&-
ENV=$CONTROL_ROOM_ENV
unset CONTROL_ROOM_ENV
if [ -n "$ENV" ]; then
  [ -r "$ENV" ] && . "$ENV"
else
  unset ENV
fi
