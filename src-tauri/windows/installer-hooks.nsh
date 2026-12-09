!macro CONTROL_ROOM_WRITE_FOLDER_VERB ROOT
  WriteRegStr HKCU "Software\Classes\${ROOT}\shell\ControlRoom" "" "Open in Control Room"
  WriteRegStr HKCU "Software\Classes\${ROOT}\shell\ControlRoom" "Icon" '"$INSTDIR\${MAINBINARYNAME}.exe",0'
  WriteRegStr HKCU "Software\Classes\${ROOT}\shell\ControlRoom\command" "" '"$INSTDIR\${MAINBINARYNAME}.exe" --open-local-terminal "%V\."'
!macroend

!macro NSIS_HOOK_POSTINSTALL
  !insertmacro CONTROL_ROOM_WRITE_FOLDER_VERB "Directory"
  !insertmacro CONTROL_ROOM_WRITE_FOLDER_VERB "Directory\Background"
  !insertmacro CONTROL_ROOM_WRITE_FOLDER_VERB "Drive"
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  DeleteRegKey HKCU "Software\Classes\Directory\shell\ControlRoom"
  DeleteRegKey HKCU "Software\Classes\Directory\Background\shell\ControlRoom"
  DeleteRegKey HKCU "Software\Classes\Drive\shell\ControlRoom"
!macroend
