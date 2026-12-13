#!/bin/sh
# Runs a Lua test with the plugin on the path and Homebrew's libcrypto.
cd "$(dirname "$0")/.." || exit 1
export FEEDER_LIBCRYPTO="${FEEDER_LIBCRYPTO:-$HOME/homebrew/opt/openssl@3/lib/libcrypto.3.dylib}"
# KOReader's own Lua (ffi/sha2.lua) for the plain-Lua fallback (FEEDER_CRYPTO_FALLBACK=1)
KO="${KOREADER_LIB:-$HOME/Developer/koreader-test/lib/koreader}"
exec luajit -e "package.path='feeder.koplugin/?.lua;test/?.lua;$KO/?.lua;'..package.path" "$@"
