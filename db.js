'use strict';

const fs = require('node:fs');
const path = require('node:path');
const Database = require('better-sqlite3');

const DATA_DIR = path.join(__dirname, 'data');
const DB_PATH = path.join(DATA_DIR, 'taskmanagement.db');

fs.mkdirSync(DATA_DIR, { recursive: true });

const db = new Database(DB_PATH);

db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
  CREATE TABLE IF NOT EXISTS tasks (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    title        TEXT    NOT NULL,
    description  TEXT    NOT NULL DEFAULT '',
    category     TEXT    NOT NULL DEFAULT 'General',
    priority     TEXT    NOT NULL DEFAULT 'medium' CHECK (priority IN ('low', 'medium', 'high')),
    due_date     TEXT,
    completed    INTEGER NOT NULL DEFAULT 0,
    completed_at TEXT,
    created_at   TEXT    NOT NULL,
    updated_at   TEXT    NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_tasks_completed ON tasks(completed);
  CREATE INDEX IF NOT EXISTS idx_tasks_due_date  ON tasks(due_date);
  CREATE INDEX IF NOT EXISTS idx_tasks_category  ON tasks(category);
`);

const now = () => new Date().toISOString();

function toDayString(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

const today = () => toDayString(new Date());

function rowToTask(row) {
  if (!row) return null;
  return {
    id: row.id,
    title: row.title,
    description: row.description || '',
    category: row.category,
    priority: row.priority,
    dueDate: row.due_date || null,
    completed: !!row.completed,
    completedAt: row.completed_at || null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

const SORTS = {
  created_desc: 'created_at DESC, id DESC',
  created_asc: 'created_at ASC, id ASC',
  due_asc: '(due_date IS NULL) ASC, due_date ASC',
  due_desc: '(due_date IS NULL) ASC, due_date DESC',
  priority_desc:
    "CASE priority WHEN 'high' THEN 3 WHEN 'medium' THEN 2 ELSE 1 END DESC, (due_date IS NULL) ASC, due_date ASC",
  title_asc: 'LOWER(title) ASC',
};

const VIEWS = new Set(['all', 'active', 'completed', 'overdue']);
const PRIORITIES = new Set(['low', 'medium', 'high']);

function listTasks(f = {}) {
  const view = VIEWS.has(f.view) ? f.view : 'all';
  const priority = PRIORITIES.has(f.priority) ? f.priority : null;
  const category = typeof f.category === 'string' && f.category.trim() ? f.category.trim() : null;
  const search = typeof f.search === 'string' ? f.search.trim() : '';
  const orderBy = SORTS[f.sort] || SORTS.created_desc;

  const where = [];
  const params = [];

  if (view === 'active') where.push('completed = 0');
  if (view === 'completed') where.push('completed = 1');
  if (view === 'overdue') {
    where.push('completed = 0 AND due_date IS NOT NULL AND due_date < ?');
    params.push(today());
  }
  if (priority) {
    where.push('priority = ?');
    params.push(priority);
  }
  if (category) {
    where.push('LOWER(category) = LOWER(?)');
    params.push(category);
  }
  if (search) {

    const escaped = search.replace(/[\\%_]/g, (c) => '\\' + c);
    where.push("(LOWER(title) LIKE ? ESCAPE '\\' OR LOWER(description) LIKE ? ESCAPE '\\')");
    params.push(`%${escaped.toLowerCase()}%`, `%${escaped.toLowerCase()}%`);
  }

  const sql = `SELECT * FROM tasks ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY ${orderBy}`;
  const stmt = db.prepare(sql);
  const rows = params.length ? stmt.all(...params) : stmt.all();
  return rows.map(rowToTask);
}

function getCounts() {
  const t = today();
  const total = db.prepare('SELECT COUNT(*) AS c FROM tasks').get().c;
  const completed = db.prepare('SELECT COUNT(*) AS c FROM tasks WHERE completed = 1').get().c;
  const overdue = db
    .prepare('SELECT COUNT(*) AS c FROM tasks WHERE completed = 0 AND due_date IS NOT NULL AND due_date < ?')
    .get(t).c;

  const priority = { high: 0, medium: 0, low: 0 };
  for (const row of db.prepare('SELECT priority, COUNT(*) AS c FROM tasks GROUP BY priority').all()) {
    priority[row.priority] = row.c;
  }

  const categories = db
    .prepare('SELECT category AS name, COUNT(*) AS count FROM tasks GROUP BY category ORDER BY LOWER(name) ASC')
    .all();

  return { total, active: total - completed, completed, overdue, priority, categories };
}

const stmtGet = db.prepare('SELECT * FROM tasks WHERE id = ?');

const getTask = (id) => rowToTask(stmtGet.get(id));

function createTask({ title, description, category, priority, dueDate }) {
  const ts = now();
  const info = db
    .prepare(
      `INSERT INTO tasks (title, description, category, priority, due_date, completed, completed_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 0, NULL, ?, ?)`
    )
    .run(title, description, category, priority, dueDate ?? null, ts, ts);
  return getTask(Number(info.lastInsertRowid));
}

function updateTask(id, patch) {
  const existing = getTask(id);
  if (!existing) return null;

  const next = { ...existing, ...patch };

  let completedAt;
  if (!next.completed) completedAt = null;
  else completedAt = existing.completedAt || now();

  db.prepare(
    `UPDATE tasks
        SET title = ?, description = ?, category = ?, priority = ?, due_date = ?,
            completed = ?, completed_at = ?, updated_at = ?
      WHERE id = ?`
  ).run(
    next.title,
    next.description,
    next.category,
    next.priority,
    next.dueDate ?? null,
    next.completed ? 1 : 0,
    completedAt,
    now(),
    id
  );
  return getTask(id);
}

function deleteTask(id) {
  const info = db.prepare('DELETE FROM tasks WHERE id = ?').run(id);
  return info.changes > 0;
}

function clearCompleted() {
  const info = db.prepare('DELETE FROM tasks WHERE completed = 1').run();
  return info.changes;
}

function seedIfEmpty() {
  const { c } = db.prepare('SELECT COUNT(*) AS c FROM tasks').get();
  if (c > 0) return false;

  const day = (offset) => {
    const d = new Date();
    d.setDate(d.getDate() + offset);
    return toDayString(d);
  };

  const samples = [
    ['Pay phone bill', 'The recharge is a day overdue — pay it online today.', 'Personal', 'medium', day(-1), 0],
    ['Prepare TaskManagement project demo', 'Walk through features, API endpoints and code structure for evaluation.', 'Study', 'high', day(2), 0],
    ['Practice 5 DSA problems', 'Arrays & strings — focus on the two-pointer technique.', 'Study', 'medium', day(1), 0],
    ['Apply for 3 internships', 'Update the résumé and tailor each cover letter.', 'Career', 'high', day(3), 0],
    ['Revise SQL — joins & indexes', 'INNER vs LEFT joins, and when indexes actually help.', 'Study', 'medium', day(5), 0],
    ['Build a mini project with login', 'Add JWT authentication to a CRUD app — a strong portfolio piece.', 'Career', 'medium', day(12), 0],
    ['Morning walk — 30 minutes', 'Light exercise before the day starts.', 'Health', 'low', day(0), 0],
    ['Organise certificates & documents', 'Scan marksheets and file internship letters.', 'College', 'low', day(7), 0],
    ['Read 20 pages of a book', '', 'Personal', 'low', null, 0],
    ['Set up project environment', 'Node.js, SQLite and the repo are ready to go.', 'Study', 'low', null, 1],
    ['Call home', '', 'Personal', 'low', null, 1],
  ];

  const insert = db.prepare(
    `INSERT INTO tasks (title, description, category, priority, due_date, completed, completed_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );

  const tx = db.transaction(() => {
    samples.forEach(([title, description, category, priority, due, completed], i) => {
      const created = new Date(Date.now() - (samples.length - i) * 7 * 3600_000).toISOString();
      const completedAt = completed ? new Date(Date.now() - 20 * 3600_000).toISOString() : null;
      insert.run(title, description, category, priority, due, completed, completedAt, created, created);
    });
  });
  tx();

  console.log(`[db] Seeded ${samples.length} sample tasks.`);
  return true;
}

module.exports = {
  db,
  listTasks,
  getCounts,
  getTask,
  createTask,
  updateTask,
  deleteTask,
  clearCompleted,
  seedIfEmpty,
  today,
};