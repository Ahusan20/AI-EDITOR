# AI Editor

A local AI coding workspace inspired by modern agentic IDEs. It combines a Monaco editor, workspace file explorer, tabs, terminal runner, repository cloning, and an Ollama-powered autonomous agent loop.

## What is included

- Multi-pane IDE layout with activity bar, file tree, tabs, editor, terminal, and agent cockpit.
- Local workspace APIs for listing, reading, writing, and refreshing files.
- Command execution through the backend, scoped to the configured workspace root.
- GitHub repository cloning into the workspace.
- Agent modes for autonomous work, focused edits, and ask-only help.
- Configurable local autonomy using Ollama with no product-tier or cloud quota baked into the app.

## Prerequisites

1. Node.js 18+
2. Ollama running locally
3. A coding model pulled in Ollama, for example:

```bash
ollama run deepseek-coder:6.7b
```

## Run it

Start the backend:

```bash
cd backend
npm install
npm run dev
```

Start the frontend in a second terminal:

```bash
cd frontend
npm install
npm run dev
```

Open `http://localhost:3000`.

## Desktop app (Windows)

Install dependencies in each folder once:

```bash
cd backend && npm install
cd ../frontend && npm install
cd ../desktop && npm install
```

Run the desktop app (it starts backend + frontend automatically):

```bash
cd desktop
npm run dev
```

Or double-click `run-desktop.cmd` from the repo root.

Desktop config is picked up from environment variables. You can optionally create `desktop/.env` (copy from `desktop/.env.example`) to set `OLLAMA_MODEL=deepseek-coder:6.7b`, `OLLAMA_URL`, and `NEXT_PUBLIC_API_URL` for local runs.

## Configuration

- `WORKSPACE_ROOT`: directory used by files, terminal commands, cloned repos, and agent tools. Defaults to `backend/repo`.
- `OLLAMA_URL`: Ollama generate endpoint. Defaults to `http://localhost:11434/api/generate`.
- `OLLAMA_MODEL`: model used by the agent. Defaults to `deepseek-coder:6.7b` (DeepSeek 7B class).
- `AGENT_MAX_ITERATIONS`: default tool-loop limit for non-unlimited requests. Defaults to `24`.
- `AGENT_MAX_RUNTIME_MS`: local runtime guard for agent requests. Defaults to `600000`.
- `AGENT_ALLOW_ABSOLUTE_PATHS=true`: lets the agent tool layer use absolute paths outside `WORKSPACE_ROOT`.

The app removes artificial product limits, but real local limits still apply: model context, machine resources, command timeouts, and your configured workspace permissions.
