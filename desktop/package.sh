#!/bin/sh
# Builds dist/Jobseek-mac-arm64.dmg, for Macs with Apple silicon.
set -e
rm -rf dist
# Path 0 puts the browser that makes PDFs inside node_modules, so it ships with the app.
PLAYWRIGHT_BROWSERS_PATH=0 npx playwright install --only-shell chromium
npm run build
node --input-type=module -e "import { packageApp } from './desktop/install.js'; await packageApp(process.cwd(), 'dist')"
app=dist/Jobseek-darwin-arm64
# Without a complete signature macOS calls a downloaded app damaged. This one is not from an Apple developer account.
codesign --force --deep --sign - "$app/Jobseek.app"
codesign --verify --strict "$app/Jobseek.app"
mkdir dist/dmg
mv "$app/Jobseek.app" dist/dmg
ln -s /Applications dist/dmg/Applications
hdiutil create -volname Jobseek -srcfolder dist/dmg -format UDZO dist/Jobseek-mac-arm64.dmg
