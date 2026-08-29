'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const store = require('./db');

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '0.0.0.0';
const PUBLIC_DIR = path.join(__dirname, 'public');
const MAX_BODY_BYTES = 1_000_000;

store.seedIfEmpty();

const PRIORITIES = ['low', 'medium', 'high'];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function isValidCalendarDate(s) {
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

function validateTask(input, { partial = false } = {}) {
  const fields = {};
  const value = {};
  const has = (k) => input[k] !== undefined;

  if (!partial || has('title')) {
    const title = typeof input.title === 'string' ? input.title.trim() : '';
    if (!title) fields.title = 'Title is required.';
    else if (title.length > 200) fields.title = 'Title must be 200 characters or fewer.';
    else value.title = title;
  }

  if (!partial || has('description')) {
    const raw = input.description;
    if (raw == null || raw === '') {
      value.description = '';
    } else if (typeof raw !== 'string') {
      fields.description = 'Description must be text.';
    } else if (raw.trim().length > 1000) {
      fields.description = 'Description must be 1000 characters or fewer.';
    } else {
      value.description = raw.trim();
    }
  }

  if (!partial || has('category')) {
    const raw = input.category;
    if (raw == null || (typeof raw === 'string' && raw.trim() === '')) {
      value.category = 'General';
    } else if (typeof raw !== 'string') {
      fields.category = 'Category must be text.';
    } else if (raw.trim().length > 50) {
      fields.category = 'Category must be 50 characters or fewer.';
    } else {
      value.category = raw.trim();
    }
  }

  if (!partial || has('priority')) {
    const raw = input.priority;
    if (raw == null || raw === '') {
      value.priority = 'medium';
    } else if (typeof raw !== 'string' || !PRIORITIES.includes(raw.toLowerCase())) {
      fields.priority = 'Priority must be low, medium or high.';
    } else {
      value.priority = raw.toLowerCase();
    }
  }

  if (!partial || has('dueDate')) {
    const raw = input.dueDate;
    if (raw == null || raw === '') {
      value.dueDate = null;
    } else if (typeof raw !== 'string' || !DATE_RE.test(raw) || !isValidCalendarDate(raw)) {
      fields.dueDate = 'Enter a valid date (YYYY-MM-DD).';
    } else {
      value.dueDate = raw;
    }
  }

  if (has('completed')) {
    if (typeof input.completed !== 'boolean') {
      fields.completed = 'Completed must be true or false.';
    } else {
      value.completed = input.completed;
    }
  }

  return { ok: Object.keys(fields).length === 0, fields, value };
}

function send(res, status, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...extraHeaders,
  });
  res.end(body);
}

const ok = (res, status, data, headers) => send(res, status, data, headers);

const fail = (res, status, message, fields) =>
  send(res, status, { error: { message, ...(fields && Object.keys(fields).length ? { fields } : {}) } });

function readBody(req, res) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(httpError(413, 'Request body too large (max 1 MB).'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(httpError(400, 'Invalid JSON in request body.'));
      }
    });
    req.on('error', () => reject(httpError(400, 'Failed to read request body.')));
  });
}

function httpError(status, message, fields) {
  const err = new Error(message);
  err.status = status;
  err.fields = fields;
  return err;
}

const api = {
  health(req, res) {
    ok(res, 200, { status: 'ok', service: 'taskmanagement-api', time: new Date().toISOString() });
  },

  async listTasks(req, res, url) {
    const q = url.searchParams;
    const tasks = store.listTasks({
      view: q.get('view') || 'all',
      priority: q.get('priority'),
      category: q.get('category'),
      search: q.get('search'),
      sort: q.get('sort'),
    });
    ok(res, 200, { tasks, counts: store.getCounts() });
  },

  async createTask(req, res, url) {
    const body = await readBody(req, res);
    const { ok: valid, fields, value } = validateTask(body);
    if (!valid) return fail(res, 400, 'Validation failed — please fix the highlighted fields.', fields);

    const allowed = new Set(['title', 'description', 'category', 'priority', 'dueDate']);
    const unknown = Object.keys(body).filter((k) => !allowed.has(k));
    if (unknown.length) return fail(res, 400, `Unknown field(s): ${unknown.join(', ')}.`);

    const task = store.createTask(value);
    ok(res, 201, { task }, { Location: `/api/tasks/${task.id}` });
  },

  getTask(req, res, url, id) {
    const task = store.getTask(id);
    if (!task) return fail(res, 404, `Task ${id} was not found.`);
    ok(res, 200, { task });
  },

  async updateTask(req, res, url, id) {
    const existing = store.getTask(id);
    if (!existing) return fail(res, 404, `Task ${id} was not found.`);

    const body = await readBody(req, res);
    const { ok: valid, fields, value } = validateTask(body);
    if (!valid) return fail(res, 400, 'Validation failed — please fix the highlighted fields.', fields);

    const task = store.updateTask(id, value);
    ok(res, 200, { task });
  },

  async patchTask(req, res, url, id) {
    const existing = store.getTask(id);
    if (!existing) return fail(res, 404, `Task ${id} was not found.`);

    const body = await readBody(req, res);
    if (!body || typeof body !== 'object' || Object.keys(body).length === 0) {
      return fail(res, 400, 'Request body must be a JSON object with at least one field.');
    }

    const accepted = ['title', 'description', 'category', 'priority', 'dueDate', 'completed'];
    const unknown = Object.keys(body).filter((k) => !accepted.includes(k));
    if (unknown.length) return fail(res, 400, `Unknown or non-patchable field(s): ${unknown.join(', ')}.`);

    const { ok: valid, fields, value } = validateTask(body, { partial: true });
    if (!valid) return fail(res, 400, 'Validation failed — please fix the highlighted fields.', fields);

    const task = store.updateTask(id, value);
    ok(res, 200, { task });
  },

  deleteTask(req, res, url, id) {
    const task = store.getTask(id);
    if (!task) return fail(res, 404, `Task ${id} was not found.`);
    store.deleteTask(id);
    ok(res, 200, { deleted: task });
  },

  clearCompleted(req, res, url) {
    const count = store.clearCompleted();
    ok(res, 200, { deleted: count });
  },
};

const routes = [
  ['GET', /^\/api\/health$/, api.health],
  ['GET', /^\/api\/tasks$/, api.listTasks],
  ['POST', /^\/api\/tasks$/, api.createTask],
  ['DELETE', /^\/api\/tasks\/completed$/, api.clearCompleted],
  ['GET', /^\/api\/tasks\/(\d+)$/, api.getTask],
  ['PUT', /^\/api\/tasks\/(\d+)$/, api.updateTask],
  ['PATCH', /^\/api\/tasks\/(\d+)$/, api.patchTask],
  ['DELETE', /^\/api\/tasks\/(\d+)$/, api.deleteTask],
];

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
};

function serveStatic(req, res, url) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8', Allow: 'GET, HEAD' });
    return res.end('405 Method Not Allowed');
  }

  let pathname = decodeURIComponent(url.pathname);
  if (pathname === '/') pathname = '/index.html';

  const filePath = path.normalize(path.join(PUBLIC_DIR, pathname));
  if (!filePath.startsWith(PUBLIC_DIR + path.sep) && filePath !== PUBLIC_DIR) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('403 Forbidden');
  }

  let stat;
  try {
    stat = fs.statSync(filePath);
  } catch {
    stat = null;
  }

  const target = stat && stat.isFile() ? filePath : path.join(PUBLIC_DIR, 'index.html');

  try {
    const data = fs.readFileSync(target);
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(target).toLowerCase()] || 'application/octet-stream',
      'Content-Length': data.length,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    });
    res.end(req.method === 'HEAD' ? undefined : data);
  } catch {
    res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('500 Internal Server Error');
  }
}

const server = http.createServer(async (req, res) => {
  const started = Date.now();
  let url;
  try {
    url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  } catch {
    return fail(res, 400, 'Invalid request URL.');
  }

  const isApi = url.pathname.startsWith('/api/');

  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    return res.end();
  }

  let status = 200;
  try {
    if (isApi) {
      let matched = false;
      for (const [method, pattern, handler] of routes) {
        const m = url.pathname.match(pattern);
        if (!m) continue;
        if (req.method !== method) continue;
        matched = true;
        await handler(req, res, url, ...m.slice(1).map(Number));
        break;
      }
      if (!matched) {
        status = 404;
        fail(res, 404, `No route for ${req.method} ${url.pathname}.`);
      }
    } else {
      serveStatic(req, res, url);
    }
  } catch (err) {
    status = err.status || 500;
    if (!res.headersSent) {
      fail(res, status, err.status ? err.message : 'Internal server error.', err.fields);
    }
    if (status >= 500) console.error('[server]', err);
  } finally {
    status = res.statusCode || status;
    console.log(`${new Date().toISOString()}  ${req.method} ${url.pathname} → ${status}  (${Date.now() - started}ms)`);
  }
});

server.listen(PORT, HOST, () => {
  console.log(`TaskManagement API + frontend running at:`);
  console.log(`  → http://localhost:${PORT}  (local)`);
  console.log(`  → http://${HOST}:${PORT}     (network)`);
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    console.log(`\n${signal} received — shutting down.`);
    server.close(() => {
      store.db.close();
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 1500).unref();
  });
}