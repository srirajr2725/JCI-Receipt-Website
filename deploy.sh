#!/bin/bash
# deploy.sh - Run this on the SERVER after pulling new code
set -e

echo "==> Building frontend..."
npm run build

echo "==> Installing/updating backend dependencies..."
npm install --omit=dev

echo "==> Restarting app with PM2..."
pm2 reload ecosystem.config.cjs --env production || pm2 start ecosystem.config.cjs --env production

echo "==> Done! App is live."
pm2 status
