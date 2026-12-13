#!/bin/sh
# Runs a Lua test with the plugin on the path and Homebrew's libcrypto.
cd "$(dirname "$0")/.." || exit 1
export FEEDER_LIBCRYPTO="${FEEDER_LIBCRYPTO:-$HOME/homebrew/opt/openssl@3/lib/libcrypto.3.dylib}"
exec luajit -e "package.path='feeder.koplugin/?.lua;test/?.lua;'..package.path" "$@"
