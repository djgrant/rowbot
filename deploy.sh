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

# Set the AI Gateway API key secret (if not already set)
echo "🔑 Checking secrets..."
if ! bunx wrangler secret list 2>/dev/null | grep -q "AI_GATEWAY_API_KEY"; then
  echo "⚠️  AI_GATEWAY_API_KEY not set. Please enter your API key:"
  bunx wrangler secret put AI_GATEWAY_API_KEY
fi

# Deploy
echo "🌐 Deploying..."
bunx wrangler deploy

echo "✅ Deployment complete!"
