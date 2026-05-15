import { exec } from 'child_process';
import cors from 'cors';
import express from 'express';
import fs from 'fs';
import path from 'path';
import util from 'util';
import { fileURLToPath } from 'url';
import { handleAiPrompt } from './ai.js';
import { handleCloneRepo, handleImportProject } from './git.js';

const app = express();
const PORT = process.env.PORT || 3001;
const execPromise = util.promisify(exec);

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const WORKSPACE_ROOT = path.resolve(process.env.WORKSPACE_ROOT || path.join(__dirname, 'repo'));

const SKIPPED_NAMES = new Set([
    '.git',
    '.next',
    'coverage',
    'dist',
    'node_modules',
    'out',
    'target',
]);

const starterFiles = {
    'README.md': '# Local AI Workspace\n\nClone a repository or start editing files here.\n',
    'src/app/page.tsx': `export default function Page() {
  return (
    <main>
      <h1>Local AI Workspace</h1>
      <p>Build with the agent cockpit, editor, and terminal.</p>
    </main>
  );
}
`,
    'package.json': JSON.stringify({
        scripts: {
            test: 'echo "Add tests for this workspace"',
        },
    }, null, 2),
};

app.use(cors());
app.use(express.json({ limit: '25mb' }));

function ensureWorkspace() {
    fs.mkdirSync(WORKSPACE_ROOT, { recursive: true });

    for (const [relativePath, content] of Object.entries(starterFiles)) {
        const target = safeResolve(relativePath);
        if (!fs.existsSync(target)) {
            fs.mkdirSync(path.dirname(target), { recursive: true });
            fs.writeFileSync(target, content);
        }
    }
}

function safeResolve(relativePath = '') {
    const normalized = String(relativePath).replace(/\\/g, '/').replace(/^\/+/, '');
    const resolved = path.resolve(WORKSPACE_ROOT, normalized);

    if (resolved !== WORKSPACE_ROOT && !resolved.startsWith(`${WORKSPACE_ROOT}${path.sep}`)) {
        const error = new Error('Path escapes the configured workspace root');
        error.status = 400;
        throw error;
    }

    return resolved;
}

function toRelativePath(absolutePath) {
    return path.relative(WORKSPACE_ROOT, absolutePath).replace(/\\/g, '/');
}

function walkDirectory(directory, depth = 0) {
    if (depth > 8) return [];

    return fs.readdirSync(directory, { withFileTypes: true })
        .filter((entry) => !SKIPPED_NAMES.has(entry.name))
        .sort((a, b) => {
            if (a.isDirectory() && !b.isDirectory()) return -1;
            if (!a.isDirectory() && b.isDirectory()) return 1;
            return a.name.localeCompare(b.name);
        })
        .slice(0, 500)
        .map((entry) => {
            const absolutePath = path.join(directory, entry.name);
            const relativePath = toRelativePath(absolutePath);

            if (entry.isDirectory()) {
                return {
                    name: entry.name,
                    path: relativePath,
                    type: 'dir',
                    children: walkDirectory(absolutePath, depth + 1),
                };
            }

            const stat = fs.statSync(absolutePath);
            return {
                name: entry.name,
                path: relativePath,
                type: 'file',
                size: stat.size,
            };
        });
}

function sendError(res, error, fallbackStatus = 500) {
    const status = error.status || fallbackStatus;
    res.status(status).json({ error: error.message || 'Request failed' });
}

app.get('/health', (_req, res) => {
    res.json({
        ok: true,
        workspaceRoot: WORKSPACE_ROOT,
    });
});

app.get('/workspace', (_req, res) => {
    try {
        ensureWorkspace();
        res.json({
            root: WORKSPACE_ROOT,
            files: walkDirectory(WORKSPACE_ROOT),
        });
    } catch (error) {
        sendError(res, error);
    }
});

app.get('/file', (req, res) => {
    try {
        ensureWorkspace();
        const filePath = safeResolve(req.query.path || '');
        if (!fs.existsSync(filePath)) {
            return res.status(404).json({ error: 'File not found' });
        }

        const stat = fs.statSync(filePath);
        if (!stat.isFile()) {
            return res.status(400).json({ error: 'Path is not a file' });
        }

        res.json({
            path: toRelativePath(filePath),
            content: fs.readFileSync(filePath, 'utf-8'),
            size: stat.size,
        });
    } catch (error) {
        sendError(res, error);
    }
});

app.post('/file', (req, res) => {
    try {
        ensureWorkspace();
        const { path: relativePath, content } = req.body;
        if (!relativePath) {
            return res.status(400).json({ error: 'File path is required' });
        }

        const filePath = safeResolve(relativePath);
        fs.mkdirSync(path.dirname(filePath), { recursive: true });
        fs.writeFileSync(filePath, String(content ?? ''), 'utf-8');

        res.json({
            message: `Saved ${toRelativePath(filePath)}`,
            path: toRelativePath(filePath),
        });
    } catch (error) {
        sendError(res, error);
    }
});

app.post('/command', async (req, res) => {
    try {
        ensureWorkspace();
        const { command, cwd, timeoutMs } = req.body;
        if (!command || typeof command !== 'string') {
            return res.status(400).json({ error: 'Command is required' });
        }

        const commandCwd = safeResolve(cwd || '');
        const result = await execPromise(command, {
            cwd: commandCwd,
            maxBuffer: 1024 * 1024 * 12,
            timeout: Number(timeoutMs || process.env.COMMAND_TIMEOUT_MS || 120000),
        });

        res.json({
            stdout: result.stdout,
            stderr: result.stderr,
        });
    } catch (error) {
        res.status(500).json({
            error: error.message || 'Command failed',
            stdout: error.stdout || '',
            stderr: error.stderr || '',
        });
    }
});

app.post('/ai', handleAiPrompt);
app.post('/clone', handleCloneRepo);
app.post('/import', handleImportProject);

const UI_DIR = process.env.AI_EDITOR_UI_DIR ? path.resolve(process.env.AI_EDITOR_UI_DIR) : null;
if (UI_DIR && fs.existsSync(path.join(UI_DIR, 'index.html'))) {
    app.use(express.static(UI_DIR, { index: false }));
    app.get('*', (_req, res) => res.sendFile(path.join(UI_DIR, 'index.html')));
}

app.listen(PORT, () => {
    ensureWorkspace();
    console.log(`Server is running on http://localhost:${PORT}`);
    console.log(`Workspace root: ${WORKSPACE_ROOT}`);
});
