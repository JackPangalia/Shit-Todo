#!/bin/bash
cd "$(dirname "$0")" || exit 1
if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 20 ]; then
  echo "Sneaker Bot needs Node.js. Opening the download page: install it, then open Sneaker Bot again."
  open https://nodejs.org/en/download 2>/dev/null
  read -r -p "Press Enter to close."
  exit 1
fi
echo "Getting ready (the first time takes a few minutes)..."
if ! { npm install --no-fund --no-audit --loglevel=error && npx playwright install chromium; }; then
  read -r -p "Setup failed. The reason is above. Press Enter to close."
  exit 1
fi
node src/app.js
