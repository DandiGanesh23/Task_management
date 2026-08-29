# TaskManagement — Full-Stack To-Do & Task Management Application

A complete full-stack web application for creating, organising and tracking tasks —
built with a JavaScript frontend, a Node.js REST API and a SQLite database.

---

## 1. Aim

> To design and develop a full-stack To-Do and Task Management web application that
> allows users to **create, read, update, delete and complete tasks**, and to
> **organise them using priorities, categories, due dates, filters and search** —
> with all task data persisted in a database, validated on both client and server,
> and served through a responsive interface that works on desktop and mobile.

### Objectives

1. Build a REST API backend (Node.js) handling all task operations: create, read, update, partial update, delete and bulk delete.
2. Persist tasks in a relational database (SQLite) with a proper schema, constraints and indexes.
3. Implement **form validation and error handling** on both the client and the server, with structured JSON error responses.
4. Connect the frontend to the backend using asynchronous **`fetch()` API requests** (JSON over HTTP).
5. Provide a **responsive UI** with filters (view / priority / category), live search, sorting, progress statistics and dark mode.
6. Ensure data integrity and security: input sanitisation, SQL-injection-safe queries, path-traversal protection, XSS-safe rendering.

---

## 2. Architecture

The application follows a classic **three-tier architecture**. The browser renders
the UI (presentation tier), the Node.js server exposes the REST API and validation
logic (application tier), and SQLite stores the data (data tier).

### 2.1 Request flow (example: adding a task)

```
User clicks "Add task"
        │
        ▼
[1] Client-side validation (app.js)
        │  empty title → inline red error, request never sent
        ▼
[2] POST /api/tasks  {title, description, category, priority, dueDate}
        │
        ▼
[3] Server-side validation (server.js)
        │  invalid data → 400 + {"error":{"fields":{...}}}
        ▼
[4] db.js → INSERT INTO tasks ... (prepared statement)
        │
        ▼
[5] 201 Created + task JSON  ──────────►  UI refresh + toast "Task added"
```

### 2.2 Technology stack

| Layer | Technology | Why |
|---|---|---|
| Frontend | HTML5, CSS3, JavaScript (ES6+) | No framework or build step needed — fast, simple, portable |
| Backend | Node.js (built-in `http` module) | Single dependency, full control of routing and errors |
| Database | SQLite (`better-sqlite3`) | Serverless relational DB — schema, constraints, indexes, zero setup |
| Communication | REST + JSON (`fetch`) | Standard, stateless, testable with curl/Postman |

### 2.3 Project structure

```
taskmanagement/
├── server.js              REST API + static server (routing, validation, errors)
├── db.js                  Database layer (schema, queries, counts, seed data)
├── package.json           Metadata, scripts (start / dev), dependencies
├── data/                  taskmanagement.db — created at runtime (git-ignored)
└── public/                Frontend — served statically by server.js
    ├── index.html         App shell: sidebar, stats, toolbar, list, modals
    ├── styles.css         Design tokens, themes, components, responsive rules
    └── app.js             State management, rendering, API client, validation
```

---

## 3. Features

| Area | Details |
|---|---|
| Task CRUD | Create, read, update (edit dialog), delete (with confirmation) |
| Completion | One-click checkbox toggle — optimistic UI, rolls back on failure |
| Organisation | Priorities (low/medium/high), categories, due dates, overdue detection |
| Views | All / Active / Completed / Overdue + priority and category filters |
| Search & sort | Debounced search (title + description), 6 sort orders |
| Statistics | Live progress ring, progress bar, clickable stat pills |
| Validation | Client-side **and** server-side, inline field errors |
| Error handling | 400/404/413/500 JSON errors, network-failure retry state, toasts |
| UX | Dark/light theme (persisted), mobile drawer + bottom-sheet modals, skeleton loading, empty states, keyboard shortcuts (`N` = new, `/` = search) |
| Bulk action | "Clear completed" deletes all finished tasks at once |

---

## 4. Getting started

### Run locally

```bash
npm install      # installs better-sqlite3 (the only dependency)
npm start        # or: node server.js
```

Open **http://localhost:3000** — the API and frontend are served by the same server.
A starter database is seeded automatically on first run.

**Requirements:** Node.js ≥ 18 (LTS recommended).

**Configuration:** `PORT` (default 3000) and `HOST` (default 0.0.0.0) environment variables.

---

## 5. REST API reference

Base URL: `http://localhost:3000/api`

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/health` | Service status |
| `GET` | `/tasks` | List tasks. Query: `view=all\|active\|completed\|overdue`, `priority=low\|medium\|high`, `category=<name>`, `search=<text>`, `sort=created_desc\|created_asc\|due_asc\|due_desc\|priority_desc\|title_asc`. Response includes aggregate `counts`. |
| `POST` | `/tasks` | Create a task (validated) → `201` |
| `GET` | `/tasks/:id` | Fetch one task |
| `PUT` | `/tasks/:id` | Replace a task (validated) |
| `PATCH` | `/tasks/:id` | Partial update — e.g. `{"completed": true}` |
| `DELETE` | `/tasks/:id` | Delete a task |
| `DELETE` | `/tasks/completed` | Bulk-delete all completed tasks |

---

## 6. Validation rules (client + server)

| Field | Rules | Default |
|---|---|---|
| `title` | Required, trimmed, 1–200 characters | — |
| `description` | Optional, ≤ 1000 characters | `""` |
| `category` | Optional, ≤ 50 characters | `General` |
| `priority` | One of `low` / `medium` / `high` | `medium` |
| `dueDate` | Optional, real calendar date (`YYYY-MM-DD`) | `null` |

Additional protections: unknown fields rejected (`400`), invalid JSON (`400`),
body > 1 MB (`413`), missing task (`404`), LIKE wildcards escaped in search,
all SQL via prepared statements, static files protected against path traversal.

---

## 7. Database schema

```sql
CREATE TABLE tasks (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  title        TEXT    NOT NULL,
  description  TEXT    NOT NULL DEFAULT '',
  category     TEXT    NOT NULL DEFAULT 'General',
  priority     TEXT    NOT NULL DEFAULT 'medium'
               CHECK (priority IN ('low','medium','high')),
  due_date     TEXT,                       -- 'YYYY-MM-DD' or NULL
  completed    INTEGER NOT NULL DEFAULT 0,
  completed_at TEXT,
  created_at   TEXT    NOT NULL,
  updated_at   TEXT    NOT NULL
);
CREATE INDEX idx_tasks_completed ON tasks(completed);
CREATE INDEX idx_tasks_due_date  ON tasks(due_date);
CREATE INDEX idx_tasks_category  ON tasks(category);
```

---

## 8. Future enhancements

- User accounts (registration/login) with per-user task isolation
- Recurring tasks and reminders (email/push)