#!/bin/bash
cd "$(dirname "$0")" || exit 1
python3 rack/serve.py &
pid=$!
ready=0
for _ in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 19 20; do
  if curl -sf -o /dev/null "http://127.0.0.1:8765/"; then
    ready=1
    break
  fi
  sleep 0.25
done
if [ "$ready" -eq 1 ]; then
  if [ -d "/Applications/Google Chrome.app" ]; then
    open -a "Google Chrome" "http://127.0.0.1:8765/"
  else
    open "http://127.0.0.1:8765/"
  fi
else
  echo "MUSE did not start. Look at the messages above."
fi
wait "$pid"
