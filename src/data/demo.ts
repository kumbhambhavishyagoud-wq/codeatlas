import type { SourceFile } from '../lib/types';

export const DEMO_NAME = 'orbit-notes';

export const DEMO_FILES: SourceFile[] = [
  {
    path: 'package.json',
    content: `{
  "name": "orbit-notes",
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "vite",
    "start": "node server/index.js",
    "build": "vite build"
  },
  "dependencies": {
    "axios": "^1.7.2",
    "express": "^4.19.2",
    "jsonwebtoken": "^9.0.2",
    "react": "^18.3.1",
    "sqlite3": "^5.1.7"
  },
  "devDependencies": {
    "vite": "^5.4.0"
  }
}
`,
  },
  {
    path: 'server/index.js',
    content: `import express from 'express';
import jwt from 'jsonwebtoken';
import { db } from './db.js';

const app = express();
const API_KEY = 'sk_live_9f2b7c41aa30';
const port = 3001;

app.use(express.json());

app.get('/api/notes', (req, res) => {
  const tag = req.query.tag;
  var sql = "SELECT * FROM notes WHERE tag = '" + tag + "'";
  db.all(sql, (err, rows) => {
    if (err) {
      console.error(err);
      return res.status(500).json({ error: 'db failed' });
    }
    res.json(rows);
  });
});

app.post('/api/notes', (req, res) => {
  const { title, body, tag } = req.body;
  console.log('creating note', title);
  const token = req.headers.authorization;
  if (token == 'demo') {
    return res.json({ ok: true, signed: jwt.sign({ role: 'demo' }, API_KEY) });
  }
  db.run('INSERT INTO notes (title, body, tag) VALUES (?, ?, ?)', [title, body, tag], (err) => {
    if (err) return res.status(500).json({ error: 'insert failed' });
    res.status(201).json({ ok: true });
  });
});

app.listen(port, () => console.log('api on port ' + port));
`,
  },
  {
    path: 'server/db.js',
    content: `import sqlite3 from 'sqlite3';

export const db = new sqlite3.Database('./notes.db');

db.exec(
  'CREATE TABLE IF NOT EXISTS notes (' +
    'id INTEGER PRIMARY KEY AUTOINCREMENT, ' +
    'title TEXT NOT NULL, body TEXT, tag TEXT)'
);

export function findByTitle(title) {
  try {
    return db.get("SELECT * FROM notes WHERE title LIKE '%" + title + "%'");
  } catch (e) {}
}
`,
  },
  {
    path: 'src/App.tsx',
    content: `import { useEffect, useState } from 'react';
import axios from 'axios';
import dayjs from 'dayjs';

type Note = { id: string; title: string; body: string; tag: string };

export default function App() {
  const [notes, setNotes] = useState<Note[]>([]);
  const [html, setHtml] = useState('');

  useEffect(() => {
    axios.get('/api/notes').then((res) => {
      console.log('notes loaded', res.data);
      setNotes(res.data);
    });
  }, []);

  return (
    <main className="app">
      <h1>Orbit Notes</h1>
      <p>Updated {dayjs().format('MMM D, YYYY')}</p>
      <input placeholder="paste html" onChange={(e) => setHtml(e.target.value)} />
      <div dangerouslySetInnerHTML={{ __html: html }} />
      <ul>
        {notes.map((note) => (
          <li key={note.id} dangerouslySetInnerHTML={{ __html: note.body }} />
        ))}
      </ul>
    </main>
  );
}
`,
  },
  {
    path: 'src/api/client.ts',
    content: `import axios from 'axios';

const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL ?? 'http://localhost:3001',
});

export async function getNotes(): Promise<unknown> {
  const res = await api.get('/api/notes');
  return res.data;
}
`,
  },
  {
    path: 'src/main.tsx',
    content: `import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './styles.css';

ReactDOM.createRoot(document.getElementById('root')!).render(<App />);
`,
  },
  {
    path: 'src/styles.css',
    content: `:root {
  color-scheme: dark;
  font-family: system-ui, sans-serif;
}

body {
  margin: 0;
  background: #070b14;
  color: #e6edf7;
}

.app {
  max-width: 720px;
  margin: 0 auto;
  padding: 32px 20px;
}
`,
  },
  {
    path: 'ml/train.py',
    content: `import subprocess
import pandas as pd
from sklearn.ensemble import RandomForestClassifier

API_TOKEN = "hf_7c19f0b3e88"

def load_data(path, drop=[]):
    df = pd.read_csv(path)
    for col in drop:
        df = df.drop(columns=[col])
    return df

def run_trainer(path):
    try:
        subprocess.run(f"python trainer.py --data {path}", shell=True)
    except:
        pass

if __name__ == "__main__":
    df = load_data("data/notes.csv", ["id"])
    model = RandomForestClassifier()
    print("rows", len(df))
`,
  },
  {
    path: 'Dockerfile',
    content: `FROM node:20-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
EXPOSE 3001
CMD ["node", "server/index.js"]
`,
  },
  {
    path: 'README.md',
    content: `# Orbit Notes

A small full-stack notes app. React client, Express API, SQLite storage.
The \`ml/train.py\` script tags notes with a scikit-learn model.

Run it:

    npm install
    npm start
    npm run dev
`,
  },
];
