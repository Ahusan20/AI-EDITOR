"use client";

import { useState } from 'react';
import Editor from '@monaco-editor/react';

export default function EditorPanel({ code, setCode }: { code: string, setCode: (c: string) => void }) {
  const [repoUrl, setRepoUrl] = useState('');
  const [cloning, setCloning] = useState(false);
  const [cloneMsg, setCloneMsg] = useState('');

  const cloneRepo = async () => {
    if (!repoUrl) return;
    setCloning(true);
    setCloneMsg('Cloning...');
    try {
      const apiUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001';
      const res = await fetch(`${apiUrl}/clone`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ repoUrl })
      });
      const data = await res.json();
      if (res.ok) {
        setCloneMsg('Cloned to /repo !');
        setCode(`// Repository successfully cloned to backend/repo\n// You can now explore the files in the backend workspace.\n\n${code}`);
      } else {
        setCloneMsg('Error: ' + data.error);
      }
    } catch {
      setCloneMsg('Failed to connect to backend.');
    }
    setCloning(false);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <div className="panel-header">
        <span>Monaco Editor</span>
      </div>
      <div className="toolbar">
        <input 
          type="text" 
          className="repo-input" 
          placeholder="GitHub Repo URL to clone..." 
          value={repoUrl}
          onChange={e => setRepoUrl(e.target.value)}
        />
        <button className="btn small-btn" onClick={cloneRepo} disabled={cloning || !repoUrl}>
          {cloning ? 'Cloning...' : 'Clone'}
        </button>
        {cloneMsg && <span style={{fontSize: '0.8rem', color: '#888'}}>{cloneMsg}</span>}
      </div>
      <div className="editor-container">
        <Editor
          height="100%"
          defaultLanguage="javascript"
          theme="vs-dark"
          value={code}
          onChange={(val) => setCode(val || '')}
          options={{
            minimap: { enabled: false },
            fontSize: 14,
            wordWrap: 'on'
          }}
        />
      </div>
    </div>
  );
}
