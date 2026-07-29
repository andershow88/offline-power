#!/bin/zsh
# Double-click launcher for Offline Document Power
cd "$(dirname "$0")"

if [ ! -d node_modules ]; then
  echo "First run — installing dependencies..."
  # ci installs exactly what package-lock.json pins, so the app is reproducible
  npm ci || exit 1
fi

( sleep 4; open "http://localhost:5175" ) &
npm start
