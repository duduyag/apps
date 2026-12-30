#!/bin/sh
# Builds downloads/PhotoSync.exe (needs Go and mingw-w64 windres).
set -e
cd "$(dirname "$0")"
x86_64-w64-mingw32-windres --preprocessor=gcc --preprocessor-arg=-E --preprocessor-arg=-xc-header --preprocessor-arg=-DRC_INVOKED app.rc -O coff -o rsrc_windows_amd64.syso
CGO_ENABLED=0 GOOS=windows GOARCH=amd64 go build -trimpath -ldflags "-s -w -H windowsgui" -o ../../downloads/PhotoSync.exe .
