#!/bin/sh
# Makes dist/feeder.koplugin.zip: unzip it into koreader/plugins on the device.
cd "$(dirname "$0")" || exit 1
mkdir -p dist
rm -f dist/feeder.koplugin.zip
zip -qr dist/feeder.koplugin.zip feeder.koplugin -x '*.DS_Store'
echo "dist/feeder.koplugin.zip"
