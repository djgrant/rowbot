#!/bin/bash
set -e

echo "🚀 Deploying RowBot to Cloudflare Workers..."

# Install dependencies if needed
if [ ! -d "node_modules" ] || [ ! -d "node_modules/wrangler" ]; then
  echo "📦 Installing dependencies..."
  bun install
fi

# Check if logged in to Cloudflare
if ! bunx wrangler whoami &>/dev/null; then
  echo "🔐 Please login to Cloudflare..."
  bunx wrangler login
fi

# Deploy
echo "🌐 Deploying..."
bunx wrangler deploy

echo "✅ Deployment complete!"
