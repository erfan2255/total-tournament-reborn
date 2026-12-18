#!/usr/bin/env bash
set -e

echo "================================================="
echo "  TOTAL TOURNAMENT REBORN v1.0.0"
echo "  Revived by erfan2255 (github.com/erfan2255)"
echo "================================================="

if ! command -v node >/dev/null 2>&1; then
  echo "[ERROR] Node.js 18+ is required: https://nodejs.org/"
  exit 1
fi

if [ ! -d "node_modules" ]; then
  echo "[1/3] Installing dependencies (first time only)..."
  npm install
fi

if [ ! -f "dist/index.html" ]; then
  echo "[2/3] Building HD web client..."
  npm run build
fi

echo "[3/3] Starting server on http://localhost:3000 ..."
npm start
