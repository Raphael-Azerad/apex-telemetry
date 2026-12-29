#!/bin/bash
# Opens the APEX workstation in your default browser. No server or install needed.
cd "$(dirname "$0")" || exit 1
if [ ! -f app/data/session_9586.js ]; then
  echo "app/data/session_9586.js is missing. APEX will start with clearly labelled SYNTHETIC demo data."
  echo "To rebuild real data: python3 tools/fetch_openf1.py   (needs Python 3.9+ and internet)"
fi
open app/index.html
