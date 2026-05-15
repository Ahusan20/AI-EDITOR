import { exec } from 'child_process';
import fs from 'fs';
import path from 'path';
import fetch from 'node-fetch';
import util from 'util';
import { fileURLToPath } from 'url';

const execPromise = util.promisify(exec);
const OLLAMA_URL = process.env.OLLAMA_URL || 'http://localhost:11434/api/generate';
const DEFAULT_MODEL = process.env.OLLAMA_MODEL || 'deepseek-coder:6.7b';
const DEFAULT_MAX_ITERATIONS = Number(process.env.AGENT_MAX_ITERATIONS || 24);
const DEFAULT_MAX_RUNTIME_MS = Number(process.env.AGENT_MAX_RUNTIME_MS || 600000);

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const WORKSPACE_ROOT = path.resolve(process.env.WORKSPACE_ROOT || path.join(__dirname, 'repo'));
const ALLOW_ABSOLUTE_PATHS = process.env.AGENT_ALLOW_ABSOLUTE_PATHS === 'true';

function resolveAgentPath(inputPath = '.') {
    const rawPath = String(inputPath || '.');

    if (path.isAbsolute(rawPath)) {
        const resolved = path.resolve(rawPath);
        if (ALLOW_ABSOLUTE_PATHS || resolved === WORKSPACE_ROOT || resolved.startsWith(`${WORKSPACE_ROOT}${path.sep}`)) {
            return resolved;
        }

        throw new Error('Absolute paths outside WORKSPACE_ROOT are disabled. Set AGENT_ALLOW_ABSOLUTE_PATHS=true to opt in.');
    }

    const resolved = path.resolve(WORKSPACE_ROOT, rawPath);
    if (resolved !== WORKSPACE_ROOT && !resolved.startsWith(`${WORKSPACE_ROOT}${path.sep}`)) {
        throw new Error('Path escapes WORKSPACE_ROOT');
    }

    return resolved;
}

const tools = {
    view_file: async (args) => {
        try {
            return fs.readFileSync(resolveAgentPath(args.path), 'utf-8');
        } catch (error) {
            return `Error: ${error.message}`;
        }
    },
    list_dir: async (args) => {
        try {
            const target = resolveAgentPath(args.path || '.');
            return fs.readdirSync(target, { withFileTypes: true })
                .map((entry) => `${entry.isDirectory() ? 'dir ' : 'file'} ${entry.name}`)
                .join('\n');
        } catch (error) {
            return `Error: ${error.message}`;
        }
    },
    write_file: async (args) => {
        try {
            const target = resolveAgentPath(args.path);
            fs.mkdirSync(path.dirname(target), { recursive: true });
            fs.writeFileSync(target, String(args.content ?? ''), 'utf-8');
            return `File ${path.relative(WORKSPACE_ROOT, target)} written successfully.`;
        } catch (error) {
            return `Error: ${error.message}`;
        }
    },
    run_command: async (args) => {
        try {
            const cwd = resolveAgentPath(args.cwd || '.');
            const { stdout, stderr } = await execPromise(String(args.command || ''), {
                cwd,
                maxBuffer: 1024 * 1024 * 12,
                timeout: Number(args.timeoutMs || process.env.COMMAND_TIMEOUT_MS || 120000),
            });
            return `STDOUT:\n${stdout}\nSTDERR:\n${stderr}`;
        } catch (error) {
            return `Error: ${error.message}\nSTDOUT:\n${error.stdout || ''}\nSTDERR:\n${error.stderr || ''}`;
        }
    },
    fetch_url: async (args) => {
        try {
            const url = String(args.url || '').trim();
            if (!url) return 'Error: url is required';
            if (!/^https?:\/\//i.test(url)) return 'Error: only http(s) urls are supported';
            const controller = new AbortController();
            const timeout = setTimeout(() => controller.abort(), Number(args.timeoutMs || 15000));
            const response = await fetch(url, {
                method: 'GET',
                redirect: 'follow',
                signal: controller.signal,
                headers: {
                    'User-Agent': 'AI-Editor-Local-Agent/0.1',
                    'Accept': 'text/html,text/plain,application/json;q=0.9,*/*;q=0.8',
                },
            });
            clearTimeout(timeout);
            const contentType = response.headers.get('content-type') || '';
            const text = await response.text();
            const limit = Number(args.maxChars || 20000);
            const clipped = text.length > limit ? `${text.slice(0, limit)}\n\n[truncated ${text.length - limit} chars]` : text;
            return `STATUS: ${response.status}\nCONTENT_TYPE: ${contentType}\nURL: ${url}\n\n${clipped}`;
        } catch (error) {
            return `Error: ${error.message}`;
        }
    },
};

const SYSTEM_PROMPT = `You are a helpful local AI assistant embedded in a desktop coding IDE.
You can inspect files, edit files, execute commands inside the configured workspace, and fetch specific URLs when asked.
Respond normally to greetings and general questions, then guide the user toward actionable next steps in the workspace.
There is no cloud quota or product-tier limit. Work is bounded only by the local model, the machine, and the request runtime.

Workspace root: ${WORKSPACE_ROOT}

Available Tools:
1. view_file: {"path": "workspace-relative path"}
2. list_dir: {"path": "workspace-relative directory path"}
3. write_file: {"path": "workspace-relative path", "content": "file content"}
4. run_command: {"command": "shell command", "cwd": "workspace-relative directory path (optional)"}
5. fetch_url: {"url": "http(s) url", "timeoutMs": 15000 (optional), "maxChars": 20000 (optional)}

To use a tool, output ONLY a JSON block like this:
TOOL_CALL: {"tool": "tool_name", "args": {"arg_name": "arg_value"}}

Wait for TOOL_RESULT before making claims about command output or file contents.
When the task is complete, stop using tools and give the user a concise summary.`;

async function callOllama(prompt, model) {
    const response = await fetch(OLLAMA_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            model,
            prompt,
            stream: false,
        }),
    });

    if (!response.ok) throw new Error(`Ollama API error: ${response.statusText}`);
    const data = await response.json();
    return data.response;
}

function resolveIterationLimit(value) {
    if (value === 'unlimited') return Number.POSITIVE_INFINITY;

    const numeric = Number(value);
    if (Number.isFinite(numeric) && numeric > 0) return Math.floor(numeric);

    return DEFAULT_MAX_ITERATIONS;
}

export const handleAiPrompt = async (req, res) => {
    try {
        const {
            prompt,
            maxIterations,
            maxRuntimeMs,
            model = DEFAULT_MODEL,
        } = req.body;

        if (!prompt) return res.status(400).json({ error: 'Prompt is required' });

        const startedAt = Date.now();
        const iterationLimit = resolveIterationLimit(maxIterations);
        const runtimeLimit = Number(maxRuntimeMs ?? DEFAULT_MAX_RUNTIME_MS);
        let currentPrompt = `${SYSTEM_PROMPT}\n\nUser request:\n${prompt}\n\n`;
        let finalResponse = '';
        let iterations = 0;
        let stoppedByRuntime = false;

        while (iterations < iterationLimit) {
            if (runtimeLimit > 0 && Date.now() - startedAt > runtimeLimit) {
                stoppedByRuntime = true;
                break;
            }

            console.log(`[AI Agent] Iteration ${iterations + 1} using ${model}...`);
            const aiOutput = await callOllama(currentPrompt, model);
            console.log(`[AI Output]\n${aiOutput}`);

            const toolCallMatch = aiOutput.match(/TOOL_CALL:\s*({.*})/s);
            if (toolCallMatch) {
                try {
                    const toolCall = JSON.parse(toolCallMatch[1]);
                    const toolName = toolCall.tool;
                    const toolArgs = toolCall.args || {};

                    let toolResult = '';
                    if (tools[toolName]) {
                        console.log(`[AI Agent] Executing tool: ${toolName}`);
                        toolResult = await tools[toolName](toolArgs);
                    } else {
                        toolResult = `Error: Tool ${toolName} not found.`;
                    }

                    currentPrompt += `${aiOutput}\n\nTOOL_RESULT:\n${toolResult}\n\n`;
                    finalResponse += `\n[Used Tool: ${toolName}]`;
                } catch (error) {
                    currentPrompt += `${aiOutput}\n\nTOOL_RESULT: Error parsing TOOL_CALL JSON. Use strictly valid JSON only.\n\n`;
                }
            } else {
                finalResponse += `\n${aiOutput}`;
                break;
            }

            iterations++;
        }

        if (Number.isFinite(iterationLimit) && iterations >= iterationLimit) {
            finalResponse += '\n\n[Agent stopped: reached configured iteration limit]';
        }

        if (stoppedByRuntime) {
            finalResponse += '\n\n[Agent stopped: reached local runtime guard]';
        }

        res.json({
            response: finalResponse.trim(),
            iterations,
            model,
        });
    } catch (error) {
        console.error('AI Error:', error);
        res.status(500).json({ error: 'Failed to communicate with AI model' });
    }
};
