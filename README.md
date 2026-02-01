# RowBot - SQL Conversational Database

Chat with an AI that speaks only SQL. Built with SolidJS and Bun.

## Quick Start

### Development

Run both frontend and backend with a single command:

```bash
bun run dev
```

This starts:
- **Frontend** (Vite dev server with HMR) - Check console output for port (usually 5173)
- **Backend** (Bun server) on http://localhost:3000

**Open the Vite URL shown in the console** (e.g., http://localhost:5173)

### Troubleshooting Port Conflicts

If you see "port in use" errors, clean up first:

```bash
# Kill all processes
pkill -f "bun run" && pkill -f "vite"
lsof -ti:3000 -ti:5173 | xargs kill -9 2>/dev/null || true

# Then start fresh
bun run dev
```

## Features

- 💬 Natural language SQL conversation
- 📊 Real-time table visualization  
- 📈 Chart rendering for data
- 📱 Fully responsive (mobile-friendly)
- 🎯 Table sorting, filtering, pinning
- ⏱️ Snapshot-based conversation history
- 👀 Animated logo with eye tracking
- ⌨️ Keyboard shortcuts (Cmd+Click actions)

## Tech Stack

- **SolidJS** + **TypeScript** - Reactive UI
- **Vite** - Fast dev server
- **Bun** + **Hono** - Backend server
- **SQLite** - In-memory database
- **Chart.js** - Visualization

## Scripts

```bash
bun run dev          # Run both frontend + backend
bun run dev:client   # Frontend only
bun run dev:server   # Backend only  
bun run build        # Build for production
bun run start        # Run production server
```

See [MIGRATION.md](./MIGRATION.md) for migration details.
