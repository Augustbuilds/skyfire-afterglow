#!/bin/bash
# Double-click to launch SKYFIRE: AFTERGLOW in Chrome.
cd "$(dirname "$0")"
PORT=8765
if command -v node >/dev/null 2>&1; then
  node serve.mjs &
else
  python3 -m http.server $PORT >/dev/null 2>&1 &
fi
SERVER=$!
sleep 1
if [ -d "/Applications/Google Chrome.app" ]; then
  open -a "Google Chrome" "http://localhost:$PORT/"
else
  open "http://localhost:$PORT/"
fi
echo "Game running at http://localhost:$PORT  (close this window to stop)"
wait $SERVER
