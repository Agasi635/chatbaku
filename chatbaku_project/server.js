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

const PORT = process.env.PORT || 3000;
const ROOMS = ["general", "music", "dating", "games"];

// Railway proxy
app.set("trust proxy", 1);

// Database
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
`);

// Session
const sessionMiddleware = session({
    secret: process.env.SESSION_SECRET || "change-this-secret-before-production",
    resave: false,
    saveUninitialized: false,
    cookie: {
        httpOnly: true,
        sameSite: "lax",
        secure: "auto",
        maxAge: 7 * 24 * 60 * 60 * 1000
    }
});

app.use(express.json({ limit: "20kb" }));
app.use(sessionMiddleware);
app.use(express.static(path.join(__dirname, "public")));

// Helpers
function getUser(id) {
    return db.prepare(
        "SELECT id, username FROM users WHERE id = ?"
    ).get(id);
}

function isLoggedIn(req, res, next) {
    if (!req.session.userId) {
        return res.status(401).json({
            error: "Giriş tələb olunur."
        });
    }

    next();
}

function publicUser(user) {
    return {
        id: user.id,
        username: user.username
    };
}

// Register
app.post("/api/register", async (req, res) => {
    const username = String(req.body.username || "").trim();
    const password = String(req.body.password || "");

    if (!/^[a-zA-Z0-9_]{3,20}$/.test(username)) {
        return res.status(400).json({
            error: "İstifadəçi adı 3-20 simvol olmalı, yalnız hərf, rəqəm və _ istifadə etməlidir."
        });
    }

    if (password.length < 8) {
        return res.status(400).json({
            error: "Şifrə ən azı 8 simvol olmalıdır."
        });
    }

    try {
        const hash = await bcrypt.hash(password, 12);

        const result = db.prepare(`
            INSERT INTO users (username, password_hash)
            VALUES (?, ?)
        `).run(username, hash);

        req.session.userId = Number(result.lastInsertRowid);

        res.json({
            user: publicUser(getUser(req.session.userId))
        });

    } catch (error) {
        if (error.code === "SQLITE_CONSTRAINT_UNIQUE") {
            return res.status(409).json({
                error: "Bu istifadəçi adı artıq mövcuddur."
            });
        }

        console.error("Register error:", error);

        res.status(500).json({
            error: "Qeydiyyat zamanı xəta baş verdi."
        });
    }
});

// Login
app.post("/api/login", async (req, res) => {
    const username = String(req.body.username || "").trim();
    const password = String(req.body.password || "");

    try {
        const user = db.prepare(`
            SELECT * FROM users
            WHERE username = ? COLLATE NOCASE
        `).get(username);

        if (!user || !(await bcrypt.compare(password, user.password_hash))) {
            return res.status(401).json({
                error: "İstifadəçi adı və ya şifrə yanlışdır."
            });
        }

        req.session.userId = user.id;

        res.json({
            user: publicUser(user)
        });

    } catch (error) {
        console.error("Login error:", error);

        res.status(500).json({
            error: "Giriş zamanı xəta baş verdi."
        });
    }
});

// Logout
app.post("/api/logout", (req, res) => {
    req.session.destroy(error => {
        if (error) {
            return res.status(500).json({
                error: "Çıxış zamanı xəta baş verdi."
            });
        }

        res.clearCookie("connect.sid");

        res.json({ ok: true });
    });
});

// Current user
app.get("/api/me", (req, res) => {
    const user = req.session.userId
        ? getUser(req.session.userId)
        : null;

    res.json({
        user: user ? publicUser(user) : null
    });
});

// Users list
app.get("/api/users", isLoggedIn, (req, res) => {
    const users = db.prepare(`
        SELECT id, username
        FROM users
        WHERE id != ?
        ORDER BY username
        LIMIT 100
    `).all(req.session.userId);

    res.json({ users });
});

// Group chat history
app.get("/api/history/:room", isLoggedIn, (req, res) => {
    const room = String(req.params.room);

    if (!ROOMS.includes(room)) {
        return res.status(400).json({
            error: "Belə söhbət otağı yoxdur."
        });
    }

    const messages = db.prepare(`
        SELECT
            m.id,
            m.sender_id,
            m.body,
            m.created_at,
            u.username
        FROM messages m
        JOIN users u ON u.id = m.sender_id
        WHERE m.room = ?
        AND m.recipient_id IS NULL
        ORDER BY m.id DESC
        LIMIT 60
    `).all(room).reverse();

    res.json({ messages });
});

// Private chat history
app.get("/api/private/:id", isLoggedIn, (req, res) => {
    const other = Number(req.params.id);
    const me = req.session.userId;

    if (!Number.isInteger(other) || other <= 0 || other === me) {
        return res.status(400).json({
            error: "İstifadəçi ID-si yanlışdır."
        });
    }

    if (!getUser(other)) {
        return res.status(404).json({
            error: "İstifadəçi tapılmadı."
        });
    }

    const messages = db.prepare(`
        SELECT
            m.id,
            m.body,
            m.created_at,
            m.sender_id,
            u.username
        FROM messages m
        JOIN users u ON u.id = m.sender_id
        WHERE
            (m.sender_id = ? AND m.recipient_id = ?)
            OR
            (m.sender_id = ? AND m.recipient_id = ?)
        ORDER BY m.id DESC
        LIMIT 60
    `).all(me, other, other, me).reverse();

    res.json({ messages });
});

// Socket.IO session
io.use((socket, next) => {
    sessionMiddleware(socket.request, {}, next);
});

io.use((socket, next) => {
    if (!socket.request.session?.userId) {
        return next(new Error("Giriş tələb olunur."));
    }

    next();
});

// Real-time chat
io.on("connection", socket => {
    const userId = socket.request.session.userId;
    const user = getUser(userId);

    if (!user) {
        return socket.disconnect(true);
    }

    console.log("User connected:", user.username);

    // Personal room
    socket.join("user:" + userId);

    // Default room
    socket.join("room:general");

    // Join group room
    socket.on("join-room", room => {
        if (!ROOMS.includes(room)) return;

        for (const r of ROOMS) {
            socket.leave("room:" + r);
        }

        socket.join("room:" + room);
    });

    // Group message
    socket.on("room-message", data => {
        if (!data || !ROOMS.includes(data.room)) return;

        const room = data.room;
        const body = String(data.body || "").trim().slice(0, 500);

        if (!body) return;

        try {
            const result = db.prepare(`
                INSERT INTO messages (sender_id, room, body)
                VALUES (?, ?, ?)
            `).run(userId, room, body);

            const message = {
                id: Number(result.lastInsertRowid),
                room,
                sender_id: userId,
                username: user.username,
                body,
                created_at: new Date().toISOString()
            };

            io.to("room:" + room).emit("room-message", message);

        } catch (error) {
            console.error("Room message error:", error);
        }
    });

    // Private message
    socket.on("private-message", data => {
        if (!data) return;

        const recipientId = Number(data.to);
        const body = String(data.body || "").trim().slice(0, 500);

        if (
            !Number.isInteger(recipientId) ||
            recipientId <= 0 ||
            recipientId === userId ||
            !body ||
            !getUser(recipientId)
        ) {
            return;
        }

        try {
            const result = db.prepare(`
                INSERT INTO messages (sender_id, recipient_id, body)
                VALUES (?, ?, ?)
            `).run(userId, recipientId, body);

            const message = {
                id: Number(result.lastInsertRowid),
                from: userId,
                username: user.username,
                body,
                created_at: new Date().toISOString()
            };

            // Recipient receives message
            io.to("user:" + recipientId).emit(
                "private-message",
                message
            );

            // Sender receives confirmation
            socket.emit("private-message", message);

        } catch (error) {
            console.error("Private message error:", error);
        }
    });

    socket.on("disconnect", () => {
        console.log("User disconnected:", user.username);
    });
});

// Error handling
app.use((err, req, res, next) => {
    console.error("Server error:", err);

    if (res.headersSent) {
        return next(err);
    }

    res.status(500).json({
        error: "Server xətası baş verdi."
    });
});

// Start server
server.listen(PORT, "0.0.0.0", () => {
    console.log(`ChatBaku işləyir. Port: ${PORT}`);
});
