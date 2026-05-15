# AI Editor

AI Editor is a local-first autonomous coding workspace that combines a Monaco-based code editor, file explorer, terminal, and an agent cockpit powered by Ollama.

Key features
- Local agent loop for reading, editing, and running commands in your workspace
- Clone GitHub repositories or import local projects into a sandboxed workspace
- Web (Next.js) frontend and an optional Electron desktop app
- Built-in terminal, file buffers, and Monaco editor for fast editing

Prerequisites
- Node.js 18+
- Ollama running locally and a coding model pulled (example: `deepseek-coder:6.7b`)

Quick start
1. Install backend dependencies and start the backend:

```bash
cd backend
npm install
npm run dev
```

2. Install frontend dependencies and start the frontend:

```bash
cd frontend
npm install
npm run dev
```

3. (Optional) Run the desktop app (starts backend + frontend automatically):

```bash
cd desktop
npm install
npm run dev
# or double-click run-desktop.cmd from the repo root
```

That's it — open `http://localhost:3000` to access the web UI.
