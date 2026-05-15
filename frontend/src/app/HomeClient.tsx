"use client";

import Editor from "@monaco-editor/react";
import { useEffect, useMemo, useState, type KeyboardEvent } from "react";

type AgentMode = "agent" | "edit" | "ask";
type MessageRole = "user" | "assistant" | "system";
type TerminalKind = "input" | "output" | "error" | "muted";

type WorkspaceEntry = {
  name: string;
  path: string;
  type: "file" | "dir";
  size?: number;
  children?: WorkspaceEntry[];
};

type FileBuffer = {
  content: string;
  savedContent: string;
  language: string;
};

type ChatMessage = {
  id: string;
  role: MessageRole;
  content: string;
};

type TerminalLine = {
  id: string;
  kind: TerminalKind;
  text: string;
};

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001";
const BOOT_FILE = "src/app/page.tsx";
const BOOT_CONTENT = `export default function Page() {
  return (
    <main>
      <h1>AI Editor</h1>
      <p>Clone a repo or start building in the local workspace.</p>
    </main>
  );
}
`;

const quickPrompts = [
  "Map the repo and identify the best next change",
  "Implement the active TODO end to end",
  "Review the active file for bugs",
  "Run the likely test command and fix failures",
];

const makeId = () => `${Date.now()}-${Math.random().toString(16).slice(2)}`;

function languageForPath(filePath: string) {
  const ext = filePath.split(".").pop()?.toLowerCase();
  const map: Record<string, string> = {
    css: "css",
    html: "html",
    js: "javascript",
    jsx: "javascript",
    json: "json",
    md: "markdown",
    mjs: "javascript",
    py: "python",
    ts: "typescript",
    tsx: "typescript",
    yml: "yaml",
    yaml: "yaml",
  };

  return ext ? map[ext] || "plaintext" : "plaintext";
}

function fileGlyph(entry: WorkspaceEntry) {
  if (entry.type === "dir") return "D";
  const ext = entry.name.split(".").pop()?.toLowerCase();
  if (ext === "tsx" || ext === "ts") return "T";
  if (ext === "jsx" || ext === "js" || ext === "mjs") return "J";
  if (ext === "css") return "C";
  if (ext === "json") return "{}";
  if (ext === "md") return "M";
  return "F";
}

function countEntries(entries: WorkspaceEntry[]): number {
  return entries.reduce((total, entry) => {
    return total + 1 + (entry.children ? countEntries(entry.children) : 0);
  }, 0);
}

function findFirstFile(entries: WorkspaceEntry[]): WorkspaceEntry | null {
  for (const entry of entries) {
    if (entry.type === "file") return entry;
    if (entry.children) {
      const child = findFirstFile(entry.children);
      if (child) return child;
    }
  }

  return null;
}

function formatBytes(size?: number) {
  if (!size) return "";
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

function FileTree({
  entries,
  activePath,
  collapsedPaths,
  dirtyPaths,
  level,
  onOpen,
  onToggle,
}: {
  entries: WorkspaceEntry[];
  activePath: string;
  collapsedPaths: Set<string>;
  dirtyPaths: Set<string>;
  level: number;
  onOpen: (path: string) => void;
  onToggle: (path: string) => void;
}) {
  return (
    <div className="file-tree" role={level === 0 ? "tree" : "group"}>
      {entries.map((entry) => {
        const isCollapsed = collapsedPaths.has(entry.path);
        const isActive = entry.path === activePath;
        const isDirty = dirtyPaths.has(entry.path);

        return (
          <div key={entry.path} className="tree-row-wrap">
            <button
              className={`tree-row ${isActive ? "active" : ""}`}
              style={{ paddingLeft: `${12 + level * 14}px` }}
              onClick={() => (entry.type === "dir" ? onToggle(entry.path) : onOpen(entry.path))}
              title={entry.path}
              type="button"
            >
              <span className="tree-twist">{entry.type === "dir" ? (isCollapsed ? ">" : "v") : ""}</span>
              <span className={`tree-glyph ${entry.type}`}>{fileGlyph(entry)}</span>
              <span className="tree-name">{entry.name}</span>
              {isDirty && <span className="dirty-dot" aria-label="Unsaved changes" />}
              {entry.type === "file" && <span className="tree-size">{formatBytes(entry.size)}</span>}
            </button>
            {entry.type === "dir" && !isCollapsed && entry.children && (
              <FileTree
                entries={entry.children}
                activePath={activePath}
                collapsedPaths={collapsedPaths}
                dirtyPaths={dirtyPaths}
                level={level + 1}
                onOpen={onOpen}
                onToggle={onToggle}
              />
            )}
          </div>
        );
      })}
    </div>
  );
}

export default function Home() {
  const [workspaceEntries, setWorkspaceEntries] = useState<WorkspaceEntry[]>([]);
  const [workspaceRoot, setWorkspaceRoot] = useState("backend/repo");
  const [backendStatus, setBackendStatus] = useState<"connecting" | "online" | "offline">("connecting");
  const [repoUrl, setRepoUrl] = useState("");
  const [cloneStatus, setCloneStatus] = useState("Ready");
  const [projectPath, setProjectPath] = useState("");
  const [importStatus, setImportStatus] = useState("Ready");
  const [collapsedPaths, setCollapsedPaths] = useState<Set<string>>(new Set());
  const [fileBuffers, setFileBuffers] = useState<Record<string, FileBuffer>>({
    [BOOT_FILE]: {
      content: BOOT_CONTENT,
      savedContent: BOOT_CONTENT,
      language: "typescript",
    },
  });
  const [openTabs, setOpenTabs] = useState<string[]>([BOOT_FILE]);
  const [activePath, setActivePath] = useState(BOOT_FILE);
  const [agentMode, setAgentMode] = useState<AgentMode>("agent");
  const [autonomy, setAutonomy] = useState(92);
  const [prompt, setPrompt] = useState("");
  const [agentBusy, setAgentBusy] = useState(false);
  const [terminalBusy, setTerminalBusy] = useState(false);
  const [terminalInput, setTerminalInput] = useState("npm test");
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: "welcome",
      role: "system",
      content:
        "Local agent cockpit is ready. Use Agent for autonomous repo work, Edit for focused changes, or Ask for explanation only.",
    },
  ]);
  const [terminalLines, setTerminalLines] = useState<TerminalLine[]>([
    {
      id: "boot",
      kind: "muted",
      text: "Terminal is scoped to the workspace root. Commands run through the local backend.",
    },
  ]);

  const dirtyPaths = useMemo(() => {
    return new Set(
      Object.entries(fileBuffers)
        .filter(([, buffer]) => buffer.content !== buffer.savedContent)
        .map(([path]) => path),
    );
  }, [fileBuffers]);

  const activeBuffer = fileBuffers[activePath];
  const totalEntries = useMemo(() => countEntries(workspaceEntries), [workspaceEntries]);

  useEffect(() => {
    let cancelled = false;

    async function bootWorkspace() {
      try {
        const res = await fetch(`${API_URL}/workspace`);
        if (!res.ok) throw new Error("workspace unavailable");
        const data = (await res.json()) as {
          root: string;
          files: WorkspaceEntry[];
        };
        if (cancelled) return;
        setBackendStatus("online");
        setWorkspaceRoot(data.root);
        setWorkspaceEntries(data.files);

        const firstFile = findFirstFile(data.files);
        if (firstFile) {
          await openWorkspaceFile(firstFile.path);
        }
      } catch {
        if (cancelled) return;
        setBackendStatus("offline");
        pushTerminal("error", `Backend offline at ${API_URL}. The editor shell still works with the sample file.`);
      }
    }

    void bootWorkspace();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function pushTerminal(kind: TerminalKind, text: string) {
    setTerminalLines((lines) => [...lines.slice(-90), { id: makeId(), kind, text }]);
  }

  function pushMessage(role: MessageRole, content: string) {
    setMessages((items) => [...items, { id: makeId(), role, content }]);
  }

  async function refreshWorkspace(autoOpen = false) {
    try {
      const res = await fetch(`${API_URL}/workspace`);
      const data = (await res.json()) as {
        root: string;
        files: WorkspaceEntry[];
      };
      if (!res.ok) throw new Error("Failed to refresh workspace");
      setBackendStatus("online");
      setWorkspaceRoot(data.root);
      setWorkspaceEntries(data.files);
      if (autoOpen) {
        const firstFile = findFirstFile(data.files);
        if (firstFile) await openWorkspaceFile(firstFile.path);
      }
    } catch (error) {
      setBackendStatus("offline");
      pushTerminal("error", error instanceof Error ? error.message : "Workspace refresh failed");
    }
  }

  async function openWorkspaceFile(path: string, force = false) {
    setActivePath(path);
    setOpenTabs((tabs) => (tabs.includes(path) ? tabs : [...tabs, path]));

    const existingBuffer = fileBuffers[path];
    if (!force && existingBuffer && existingBuffer.content !== existingBuffer.savedContent) return;

    try {
      const res = await fetch(`${API_URL}/file?path=${encodeURIComponent(path)}`);
      const data = (await res.json()) as { content: string };
      if (!res.ok) throw new Error("Unable to read file");
      setFileBuffers((buffers) => ({
        ...buffers,
        [path]: {
          content: data.content,
          savedContent: data.content,
          language: languageForPath(path),
        },
      }));
    } catch (error) {
      pushTerminal("error", error instanceof Error ? error.message : `Could not open ${path}`);
    }
  }

  async function saveFile(path: string) {
    const buffer = fileBuffers[path];
    if (!buffer) return;

    try {
      const res = await fetch(`${API_URL}/file`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ path, content: buffer.content }),
      });
      const data = (await res.json()) as { message?: string; error?: string };
      if (!res.ok) throw new Error(data.error || "Save failed");
      setFileBuffers((buffers) => ({
        ...buffers,
        [path]: {
          ...buffers[path],
          savedContent: buffers[path].content,
        },
      }));
      pushTerminal("muted", data.message || `Saved ${path}`);
      await refreshWorkspace();
    } catch (error) {
      pushTerminal("error", error instanceof Error ? error.message : `Could not save ${path}`);
    }
  }

  async function saveAll() {
    const paths = Array.from(dirtyPaths);
    for (const path of paths) {
      await saveFile(path);
    }
  }

  async function cloneRepository() {
    if (!repoUrl.trim()) return;
    setCloneStatus("Cloning");
    pushTerminal("input", `clone ${repoUrl.trim()}`);

    try {
      const res = await fetch(`${API_URL}/clone`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ repoUrl: repoUrl.trim() }),
      });
      const data = (await res.json()) as { message?: string; repoDir?: string; error?: string };
      if (!res.ok) throw new Error(data.error || "Clone failed");
      setCloneStatus("Cloned");
      pushTerminal("output", `${data.message || "Repository cloned"}\n${data.repoDir || ""}`.trim());
      await refreshWorkspace(true);
    } catch (error) {
      setCloneStatus("Clone failed");
      pushTerminal("error", error instanceof Error ? error.message : "Clone failed");
    }
  }

  async function importProject() {
    if (!projectPath.trim()) return;
    setImportStatus("Importing");
    pushTerminal("input", `import ${projectPath.trim()}`);

    try {
      const res = await fetch(`${API_URL}/import`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ projectPath: projectPath.trim() }),
      });
      const data = (await res.json()) as { message?: string; projectDir?: string; sourcePath?: string; error?: string };
      if (!res.ok) throw new Error(data.error || "Import failed");
      setImportStatus("Imported");
      pushTerminal("output", `${data.message || "Project imported"}\nSource: ${data.sourcePath || ""}\nDestination: ${data.projectDir || ""}`.trim());
      setProjectPath("");
      await refreshWorkspace(true);
    } catch (error) {
      setImportStatus("Import failed");
      pushTerminal("error", error instanceof Error ? error.message : "Import failed");
    }
  }

  async function runTerminalCommand() {
    const command = terminalInput.trim();
    if (!command || terminalBusy) return;
    setTerminalBusy(true);
    pushTerminal("input", `$ ${command}`);

    try {
      const res = await fetch(`${API_URL}/command`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ command }),
      });
      const data = (await res.json()) as { stdout?: string; stderr?: string; error?: string };
      if (!res.ok) throw new Error(data.error || "Command failed");
      if (data.stdout?.trim()) pushTerminal("output", data.stdout.trim());
      if (data.stderr?.trim()) pushTerminal("error", data.stderr.trim());
      if (!data.stdout?.trim() && !data.stderr?.trim()) pushTerminal("muted", "Command completed with no output.");
      await refreshWorkspace();
    } catch (error) {
      pushTerminal("error", error instanceof Error ? error.message : "Command failed");
    } finally {
      setTerminalBusy(false);
    }
  }

  async function sendAgentMessage() {
    const request = prompt.trim();
    if (!request || agentBusy) return;

    const normalized = request.toLowerCase();
    if (/^(hi|hello|hey|yo|sup|hiya|hii+)$/.test(normalized)) {
      setPrompt("");
      pushMessage("user", request);
      pushMessage("assistant", "Hi. Tell me what you want to build or change in this workspace.");
      return;
    }

    setPrompt("");
    setAgentBusy(true);
    pushMessage("user", request);

    const modeInstruction =
      agentMode === "agent"
        ? "Act autonomously. Inspect, edit, and run commands until the task is handled."
        : agentMode === "edit"
          ? "Make a focused code change and explain the files touched."
          : "Answer directly. Do not edit files unless explicitly asked.";

    const context = [
      modeInstruction,
      `Autonomy: ${autonomy}/100. Prefer decisive local tool use when useful.`,
      `Workspace root: ${workspaceRoot}`,
      `Active file: ${activePath}`,
      `Open tabs: ${openTabs.join(", ")}`,
      `Active file content:\n${activeBuffer?.content || ""}`,
      `User request: ${request}`,
    ].join("\n\n");

    try {
      const res = await fetch(`${API_URL}/ai`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: context,
          mode: agentMode,
          maxIterations: agentMode === "agent" ? "unlimited" : Math.max(6, Math.ceil(autonomy / 8)),
          maxRuntimeMs: agentMode === "agent" ? 0 : 180000,
        }),
      });
      const data = (await res.json()) as { response?: string; error?: string };
      if (!res.ok) throw new Error(data.error || "AI backend failed");
      pushMessage("assistant", data.response || "Done.");
      await refreshWorkspace();
      if (activePath && !dirtyPaths.has(activePath)) {
        await openWorkspaceFile(activePath, true);
      }
    } catch (error) {
      pushMessage(
        "assistant",
        error instanceof Error
          ? `I could not reach the local agent backend: ${error.message}`
          : "I could not reach the local agent backend.",
      );
    } finally {
      setAgentBusy(false);
    }
  }

  function updateActiveContent(value: string) {
    setFileBuffers((buffers) => ({
      ...buffers,
      [activePath]: {
        content: value,
        savedContent: buffers[activePath]?.savedContent || "",
        language: buffers[activePath]?.language || languageForPath(activePath),
      },
    }));
  }

  function closeTab(path: string) {
    setOpenTabs((tabs) => {
      const nextTabs = tabs.filter((tab) => tab !== path);
      if (path === activePath) {
        setActivePath(nextTabs.at(-1) || BOOT_FILE);
      }
      return nextTabs.length ? nextTabs : [BOOT_FILE];
    });
  }

  function toggleFolder(path: string) {
    setCollapsedPaths((paths) => {
      const next = new Set(paths);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  }

  function onTerminalKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Enter") {
      event.preventDefault();
      void runTerminalCommand();
    }
  }

  function onPromptKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      void sendAgentMessage();
    }
  }

  return (
    <main className="ide-shell">
      <aside className="activity-bar" aria-label="Primary navigation">
        <button className="activity-button active" aria-label="Explorer" title="Explorer" type="button">
          E
        </button>
        <button className="activity-button" aria-label="Search" title="Search" type="button">
          S
        </button>
        <button className="activity-button" aria-label="Source control" title="Source control" type="button">
          G
        </button>
        <button className="activity-button" aria-label="Runs" title="Runs" type="button">
          R
        </button>
        <div className={`status-light ${backendStatus}`} title={`Backend ${backendStatus}`} />
      </aside>

      <aside className="explorer-panel">
        <div className="panel-heading">
          <div>
            <p className="eyebrow">Workspace</p>
            <h1>AI Editor</h1>
          </div>
          <button className="icon-button" onClick={() => void refreshWorkspace()} title="Refresh files" type="button">
            R
          </button>
        </div>

        <div className="repo-tools">
          <input
            className="repo-input"
            onChange={(event) => setRepoUrl(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") void cloneRepository();
            }}
            placeholder="GitHub repo URL"
            value={repoUrl}
          />
          <button className="primary-button compact" disabled={!repoUrl.trim()} onClick={cloneRepository} type="button">
            Clone
          </button>
          <span className="tool-note">{cloneStatus}</span>
        </div>

        <div className="repo-tools">
          <input
            className="repo-input"
            onChange={(event) => setProjectPath(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") void importProject();
            }}
            placeholder="Local project path (e.g., C:/Users/name/project)"
            value={projectPath}
          />
          <button className="primary-button compact" disabled={!projectPath.trim()} onClick={importProject} type="button">
            Import
          </button>
          <span className="tool-note">{importStatus}</span>
        </div>

        <div className="workspace-meta">
          <span>{totalEntries || 1} items</span>
          <span title={workspaceRoot}>{workspaceRoot}</span>
        </div>

        <div className="tree-scroll">
          {workspaceEntries.length ? (
            <FileTree
              entries={workspaceEntries}
              activePath={activePath}
              collapsedPaths={collapsedPaths}
              dirtyPaths={dirtyPaths}
              level={0}
              onOpen={(path) => void openWorkspaceFile(path)}
              onToggle={toggleFolder}
            />
          ) : (
            <div className="empty-state">
              <p>Backend workspace is not loaded.</p>
              <button className="secondary-button" onClick={() => void refreshWorkspace(true)} type="button">
                Retry
              </button>
            </div>
          )}
        </div>
      </aside>

      <section className="editor-workspace">
        <header className="command-bar">
          <div className="command-search">
            <span className="command-icon">/</span>
            <input
              aria-label="Command palette"
              placeholder="Ask, search, run, edit, explain..."
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  setPrompt(event.currentTarget.value);
                  event.currentTarget.value = "";
                }
              }}
            />
          </div>
          <div className="command-actions">
            <button className="secondary-button" disabled={!dirtyPaths.size} onClick={() => void saveAll()} type="button">
              Save all
            </button>
            <button className="primary-button" onClick={() => void runTerminalCommand()} type="button">
              Run
            </button>
          </div>
        </header>

        <nav className="tab-strip" aria-label="Open files">
          {openTabs.map((path) => (
            <div className={`tab ${path === activePath ? "active" : ""}`} key={path} title={path}>
              <button className="tab-main" onClick={() => setActivePath(path)} type="button">
                <span>{path.split("/").pop()}</span>
                {dirtyPaths.has(path) && <span className="dirty-dot" aria-label="Unsaved changes" />}
              </button>
              <button className="tab-close" onClick={() => closeTab(path)} type="button" aria-label={`Close ${path}`}>
                x
              </button>
            </div>
          ))}
        </nav>

        <div className="editor-shell">
          <Editor
            height="100%"
            language={activeBuffer?.language || languageForPath(activePath)}
            onChange={(value) => updateActiveContent(value || "")}
            options={{
              automaticLayout: true,
              bracketPairColorization: { enabled: true },
              fontFamily: "JetBrains Mono, Consolas, monospace",
              fontLigatures: true,
              fontSize: 13,
              lineHeight: 21,
              minimap: { enabled: true },
              padding: { top: 14, bottom: 14 },
              renderLineHighlight: "all",
              scrollBeyondLastLine: false,
              smoothScrolling: true,
              tabSize: 2,
              wordWrap: "on",
            }}
            theme="vs-dark"
            value={activeBuffer?.content || ""}
          />
        </div>

        <section className="bottom-panel">
          <div className="bottom-tabs">
            <span className="bottom-tab active">Terminal</span>
            <span className="bottom-tab">Problems</span>
            <span className="bottom-tab">Review</span>
            <button className="icon-button" disabled={!activeBuffer} onClick={() => void saveFile(activePath)} type="button">
              Save
            </button>
          </div>
          <div className="terminal-output" aria-live="polite">
            {terminalLines.map((line) => (
              <pre className={`terminal-line ${line.kind}`} key={line.id}>
                {line.text}
              </pre>
            ))}
          </div>
          <div className="terminal-input-row">
            <span>$</span>
            <input onChange={(event) => setTerminalInput(event.target.value)} onKeyDown={onTerminalKeyDown} value={terminalInput} aria-label="Terminal command" />
            <button className="primary-button compact" disabled={terminalBusy} onClick={() => void runTerminalCommand()} type="button">
              {terminalBusy ? "Running" : "Run"}
            </button>
          </div>
        </section>
      </section>

      <aside className="agent-panel">
        <div className="agent-header">
          <div>
            <p className="eyebrow">Agent Cockpit</p>
            <h2>Local autonomy</h2>
          </div>
          <span className="agent-badge">Local only</span>
        </div>

        <div className="mode-switch" role="tablist" aria-label="Agent mode">
          {(["agent", "edit", "ask"] as AgentMode[]).map((mode) => (
            <button
              aria-selected={agentMode === mode}
              className={agentMode === mode ? "active" : ""}
              key={mode}
              onClick={() => setAgentMode(mode)}
              role="tab"
              type="button"
            >
              {mode}
            </button>
          ))}
        </div>

        <label className="range-label">
          <span>Autonomy</span>
          <strong>{autonomy}%</strong>
          <input
            aria-label="Autonomy"
            max={100}
            min={1}
            onChange={(event) => setAutonomy(Number(event.target.value))}
            type="range"
            value={autonomy}
          />
        </label>

        <div className="context-grid">
          <div>
            <span>Active</span>
            <strong>{activePath.split("/").pop()}</strong>
          </div>
          <div>
            <span>Dirty</span>
            <strong>{dirtyPaths.size}</strong>
          </div>
          <div>
            <span>Open</span>
            <strong>{openTabs.length}</strong>
          </div>
          <div>
            <span>Status</span>
            <strong>{backendStatus}</strong>
          </div>
        </div>

        <div className="quick-prompts">
          {quickPrompts.map((item) => (
            <button key={item} onClick={() => setPrompt(item)} type="button">
              {item}
            </button>
          ))}
        </div>

        <div className="chat-log">
          {messages.map((message) => (
            <article className={`chat-message ${message.role}`} key={message.id}>
              <span>{message.role}</span>
              <p>{message.content}</p>
            </article>
          ))}
          {agentBusy && (
            <article className="chat-message assistant">
              <span>assistant</span>
              <p>Working through the local agent loop...</p>
            </article>
          )}
        </div>

        <div className="composer">
          <textarea
            onChange={(event) => setPrompt(event.target.value)}
            onKeyDown={onPromptKeyDown}
            placeholder="Describe the change. Agent mode can read, edit, and run commands locally."
            value={prompt}
          />
          <button className="primary-button" disabled={!prompt.trim() || agentBusy} onClick={() => void sendAgentMessage()} type="button">
            {agentBusy ? "Working" : "Send"}
          </button>
        </div>
      </aside>
    </main>
  );
}
