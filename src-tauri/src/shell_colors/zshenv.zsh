rm -f -- "${(%):-%x}"
rmdir -- "$ZDOTDIR" 2>/dev/null
if [[ -n $CONTROL_ROOM_ZDOTDIR ]]; then
  export ZDOTDIR=$CONTROL_ROOM_ZDOTDIR
else
  unset ZDOTDIR
fi
unset CONTROL_ROOM_ZDOTDIR
if [[ -o interactive && -z $NO_COLOR ]]; then
  __control_room_colors() {
    precmd_functions=(${precmd_functions:#__control_room_colors})
    unfunction __control_room_colors
    if [[ $PROMPT != *(%F|%K|%\{|$(printf "\\033")|\$\(|\$\{|\`)* ]]; then
      PROMPT="%F{green}$PROMPT%f"
    fi
    if [[ $(whence -w ls) == *command ]] && ls --color=auto -d / >/dev/null 2>&1; then
      alias ls="ls --color=auto"
    fi
  }
  precmd_functions+=(__control_room_colors)
fi
if [[ -r ${ZDOTDIR:-$HOME}/.zshenv ]]; then
  source "${ZDOTDIR:-$HOME}/.zshenv"
fi
