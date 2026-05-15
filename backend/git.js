import simpleGit from 'simple-git';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const WORKSPACE_ROOT = path.resolve(process.env.WORKSPACE_ROOT || path.join(__dirname, 'repo'));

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

export const handleCloneRepo = async (req, res) => {
    try {
        const { repoUrl } = req.body;

        if (!repoUrl) {
            return res.status(400).json({ error: 'Repository URL is required' });
        }

        const repoDir = WORKSPACE_ROOT;

        // Check if repo directory exists
        if (fs.existsSync(repoDir)) {
            // Option 1: Remove existing and clone anew
            fs.rmSync(repoDir, { recursive: true, force: true });
        }

        fs.mkdirSync(repoDir, { recursive: true });

        const git = simpleGit();
        await git.clone(repoUrl, repoDir);

        res.json({ message: 'Repository cloned successfully', repoDir });

    } catch (error) {
        console.error('Git Clone Error:', error);
        res.status(500).json({ error: 'Failed to clone repository' });
    }
};

export const handleGitStatus = async (_req, res) => {
    try {
        if (!fs.existsSync(path.join(WORKSPACE_ROOT, '.git'))) {
            return res.json({ ok: false, error: 'No git repository found in workspace root.' });
        }

        const git = simpleGit({ baseDir: WORKSPACE_ROOT });
        const status = await git.status();
        res.json({ ok: true, status });
    } catch (error) {
        res.status(500).json({ ok: false, error: error.message || 'Failed to read git status' });
    }
};

export const handleGitDiff = async (req, res) => {
    try {
        if (!fs.existsSync(path.join(WORKSPACE_ROOT, '.git'))) {
            return res.json({ ok: false, error: 'No git repository found in workspace root.' });
        }

        const filePath = req.query.path ? String(req.query.path) : '';
        const staged = String(req.query.staged || '') === 'true';
        if (filePath) safeResolve(filePath);

        const git = simpleGit({ baseDir: WORKSPACE_ROOT });
        const args = [];
        if (staged) args.push('--cached');
        if (filePath) {
            args.push('--');
            args.push(filePath);
        }

        const diff = args.length ? await git.diff(args) : await git.diff();
        res.json({ ok: true, diff });
    } catch (error) {
        res.status(500).json({ ok: false, error: error.message || 'Failed to read git diff' });
    }
};

export const handleGitCommit = async (req, res) => {
    try {
        if (!fs.existsSync(path.join(WORKSPACE_ROOT, '.git'))) {
            return res.json({ ok: false, error: 'No git repository found in workspace root.' });
        }

        const message = String(req.body?.message || '').trim();
        if (!message) return res.status(400).json({ ok: false, error: 'Commit message is required' });

        const git = simpleGit({ baseDir: WORKSPACE_ROOT });
        await git.add(['-A']);
        const result = await git.commit(message);
        res.json({ ok: true, result });
    } catch (error) {
        res.status(500).json({ ok: false, error: error.message || 'Failed to commit' });
    }
};

export const handleGitBranches = async (_req, res) => {
    try {
        if (!fs.existsSync(path.join(WORKSPACE_ROOT, '.git'))) {
            return res.json({ ok: false, error: 'No git repository found in workspace root.' });
        }

        const git = simpleGit({ baseDir: WORKSPACE_ROOT });
        const branches = await git.branch();
        res.json({ ok: true, branches });
    } catch (error) {
        res.status(500).json({ ok: false, error: error.message || 'Failed to read branches' });
    }
};

function copyDirSync(src, dest) {
    if (!fs.existsSync(dest)) {
        fs.mkdirSync(dest, { recursive: true });
    }

    const files = fs.readdirSync(src);
    files.forEach(file => {
        const srcPath = path.join(src, file);
        const destPath = path.join(dest, file);
        
        // Skip node_modules, .git, and other common directories
        if (['.git', 'node_modules', '.next', 'dist', 'build', 'coverage'].includes(file)) {
            return;
        }

        const stat = fs.statSync(srcPath);
        if (stat.isDirectory()) {
            copyDirSync(srcPath, destPath);
        } else {
            fs.copyFileSync(srcPath, destPath);
        }
    });
}

export const handleImportProject = async (req, res) => {
    try {
        const { projectPath } = req.body;

        if (!projectPath) {
            return res.status(400).json({ error: 'Project path is required' });
        }

        // Resolve and validate the project path
        const absoluteProjectPath = path.resolve(projectPath);

        // Check if the project path exists
        if (!fs.existsSync(absoluteProjectPath)) {
            return res.status(400).json({ error: 'Project path does not exist' });
        }

        // Check if it's a directory
        if (!fs.statSync(absoluteProjectPath).isDirectory()) {
            return res.status(400).json({ error: 'Project path must be a directory' });
        }

        const repoDir = WORKSPACE_ROOT;

        // Clear existing workspace
        if (fs.existsSync(repoDir)) {
            fs.rmSync(repoDir, { recursive: true, force: true });
        }

        fs.mkdirSync(repoDir, { recursive: true });

        // Copy the project into the workspace
        copyDirSync(absoluteProjectPath, repoDir);

        res.json({ 
            message: 'Project imported successfully', 
            projectDir: repoDir,
            sourcePath: absoluteProjectPath 
        });

    } catch (error) {
        console.error('Import Project Error:', error);
        res.status(500).json({ error: error.message || 'Failed to import project' });
    }
};
