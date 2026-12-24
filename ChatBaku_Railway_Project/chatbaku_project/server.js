const express = require("express");
const http = require("http");
const path = require("path");
const fs = require("fs");
const session = require("express-session");
const bcrypt = require("bcryptjs");
const Database = require("better-sqlite3");
const { Server } = require("socket.io");

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const PORT = Number(process.env.PORT) || 3000;
const ROOMS = ["general", "music", "dating", "games"];
const DB_PATH = process.env.DB_PATH || path.join(__dirname, "chatbaku.sqlite");

fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

const db = new Database(DB_PATH);
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL COLLATE NOCASE UNIQUE,
    password_hash TEXT NOT NULL,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sender_id INTEGER NOT NULL,
    recipient_id INTEGER,
    room TEXT,
    body TEXT NOT NULL,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(sender_id) REFERENCES users(id),
    FOREIGN KEY(recipient_id) REFERENCES users(id)
  );

  CREATE INDEX IF NOT EXISTS idx_room_messages
    ON messages(room, recipient_id, id);
  CREATE INDEX IF NOT EXISTS idx_private_messages
    ON messages(sender_id, recipient_id, id);
`);

app.set("trust proxy", 1);
app.use(express.json({ limit: "20kb" }));

const sessionSecret = process.env.SESSION_SECRET;
if (!sessionSecret && process.env.NODE_ENV === "production") {
  throw new Error("SESSION_SECRET dəyişəni Railway Variables bölməsində təyin edilməlidir.");
}

const sessionMiddleware = session({
  name: "chatbaku.sid",
  secret: sessionSecret || "local-development-secret-change-before-deploy",
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: 7 * 24 * 60 * 60 * 1000
  }
});

app.use(sessionMiddleware);
app.use(express.static(path.join(__dirname, "public")));

function getUser(id) {
  return db.prepare("SELECT id, username FROM users WHERE id = ?").get(id);
}

function requireLogin(req, res, next) {
  if (!req.session.userId) {
    return res.status(401).json({ error: "Davam etmək üçün giriş edin." });
  }
  next();
}

function regenerateSession(req) {
  return new Promise((resolve, reject) => {
    req.session.regenerate(err => err ? reject(err) : resolve());
  });
}

function saveSession(req) {
  return new Promise((resolve, reject) => {
    req.session.save(err => err ? reject(err) : resolve());
  });
}

// Health check — Railway deployment yoxlaması üçün.
app.get("/health", (req, res) => {
  res.json({ ok: true, app: "ChatBaku" });
});

app.post("/api/register", async (req, res) => {
  const username = String(req.body.username || "").trim();
  const password = String(req.body.password || "");

  if (!/^[a-zA-Z0-9_]{3,20}$/.test(username)) {
    return res.status(400).json({
      error: "İstifadəçi adı 3–20 simvol olmalı, yalnız hərf, rəqəm və _ istifadə etməlidir."
    });
  }
  if (password.length < 8 || password.length > 72) {
    return res.status(400).json({ error: "Şifrə 8–72 simvol arasında olmalıdır." });
  }

  try {
    const hash = await bcrypt.hash(password, 12);
    const result = db.prepare(
      "INSERT INTO users (username, password_hash) VALUES (?, ?)"
    ).run(username, hash);

    await regenerateSession(req);
    req.session.userId = Number(result.lastInsertRowid);
    await saveSession(req);

    res.json({ user: getUser(req.session.userId) });
  } catch (err) {
    if (err.code === "SQLITE_CONSTRAINT_UNIQUE") {
      return res.status(409).json({ error: "Bu istifadəçi adı artıq mövcuddur." });
    }
    console.error("Register error:", err);
    res.status(500).json({ error: "Qeydiyyat zamanı xəta baş verdi." });
  }
});

app.post("/api/login", async (req, res) => {
  const username = String(req.body.username || "").trim();
  const password = String(req.body.password || "");

  try {
    const row = db.prepare(
      "SELECT id, username, password_hash FROM users WHERE username = ? COLLATE NOCASE"
    ).get(username);

    if (!row || !(await bcrypt.compare(password, row.password_hash))) {
      return res.status(401).json({ error: "İstifadəçi adı və ya şifrə yanlışdır." });
    }

    await regenerateSession(req);
    req.session.userId = row.id;
    await saveSession(req);

    res.json({ user: getUser(row.id) });
  } catch (err) {
    console.error("Login error:", err);
    res.status(500).json({ error: "Giriş zamanı xəta baş verdi." });
  }
});

app.post("/api/logout", (req, res) => {
  req.session.destroy(err => {
    if (err) return res.status(500).json({ error: "Çıxış alınmadı." });
    res.clearCookie("chatbaku.sid");
    res.json({ ok: true });
  });
});

app.get("/api/me", (req, res) => {
  const user = req.session.userId ? getUser(req.session.userId) : null;
  res.json({ user: user || null });
});

app.get("/api/users", requireLogin, (req, res) => {
  const users = db.prepare(
    "SELECT id, username FROM users WHERE id != ? ORDER BY username LIMIT 200"
  ).all(req.session.userId);
  res.json({ users });
});

app.get("/api/history/:room", requireLogin, (req, res) => {
  const room = String(req.params.room);
  if (!ROOMS.includes(room)) {
    return res.status(400).json({ error: "Söhbət otağı tapılmadı." });
  }

  const messages = db.prepare(`
    SELECT m.id, m.sender_id, m.body, m.created_at, u.username
    FROM messages m
    JOIN users u ON u.id = m.sender_id
    WHERE m.room = ? AND m.recipient_id IS NULL
    ORDER BY m.id DESC LIMIT 60
  `).all(room).reverse();

  res.json({ messages });
});

app.get("/api/private/:id", requireLogin, (req, res) => {
  const otherId = Number(req.params.id);
  const myId = req.session.userId;

  if (!Number.isInteger(otherId) || otherId <= 0 || otherId === myId) {
    return res.status(400).json({ error: "İstifadəçi ID-si yanlışdır." });
  }
  if (!getUser(otherId)) {
    return res.status(404).json({ error: "İstifadəçi tapılmadı." });
  }

  const messages = db.prepare(`
    SELECT m.id, m.body, m.created_at, m.sender_id, u.username
    FROM messages m
    JOIN users u ON u.id = m.sender_id
    WHERE (m.sender_id = ? AND m.recipient_id = ?)
       OR (m.sender_id = ? AND m.recipient_id = ?)
    ORDER BY m.id DESC LIMIT 60
  `).all(myId, otherId, otherId, myId).reverse();

  res.json({ messages });
});

// Socket.IO eyni sessiyadan istifadə edir.
io.use((socket, next) => {
  sessionMiddleware(socket.request, {}, next);
});
io.use((socket, next) => {
  if (!socket.request.session || !socket.request.session.userId) {
    return next(new Error("Giriş tələb olunur."));
  }
  next();
});

io.on("connection", socket => {
  const userId = socket.request.session.userId;
  const user = getUser(userId);
  if (!user) return socket.disconnect(true);

  socket.join(`user:${userId}`);
  socket.join("room:general");

  socket.on("join-room", room => {
    if (!ROOMS.includes(room)) return;
    for (const name of ROOMS) socket.leave(`room:${name}`);
    socket.join(`room:${room}`);
  });

  socket.on("room-message", data => {
    if (!data || !ROOMS.includes(data.room)) return;
    const body = String(data.body || "").trim().slice(0, 500);
    if (!body) return;

    try {
      const result = db.prepare(
        "INSERT INTO messages (sender_id, room, body) VALUES (?, ?, ?)"
      ).run(userId, data.room, body);

      io.to(`room:${data.room}`).emit("room-message", {
        id: Number(result.lastInsertRowid),
        room: data.room,
        sender_id: userId,
        username: user.username,
        body,
        created_at: new Date().toISOString()
      });
    } catch (err) {
      console.error("Room message error:", err);
    }
  });

  socket.on("private-message", data => {
    if (!data) return;
    const recipientId = Number(data.to);
    const body = String(data.body || "").trim().slice(0, 500);

    if (!Number.isInteger(recipientId) || recipientId <= 0 ||
        recipientId === userId || !body || !getUser(recipientId)) return;

    try {
      const result = db.prepare(
        "INSERT INTO messages (sender_id, recipient_id, body) VALUES (?, ?, ?)"
      ).run(userId, recipientId, body);

      const payload = {
        id: Number(result.lastInsertRowid),
        from: userId,
        sender_id: userId,
        username: user.username,
        body,
        created_at: new Date().toISOString()
      };

      io.to(`user:${recipientId}`).emit("private-message", payload);
      socket.emit("private-message", payload);
    } catch (err) {
      console.error("Private message error:", err);
    }
  });
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`ChatBaku server started on port ${PORT}`);
});

function shutdown() {
  server.close(() => {
    db.close();
    process.exit(0);
  });
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
