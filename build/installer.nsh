!macro customInstall
  ; Distinguish an installed copy from the portable ZIP built from the same app files.
  FileOpen $0 "$INSTDIR\resources\map-maker-installed" w
  FileClose $0
!macroend
