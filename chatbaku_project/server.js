const express = require("express");
const http = require("http");
const path = require("path");
const session = require("express-session");
const bcrypt = require("bcryptjs");
const Database = require("better-sqlite3");
const { Server } = require("socket.io");

const app = express();
const server = http.createServer(app);
const io = new Server(server);
const db = new Database(process.env.DB_PATH || "chatbaku.sqlite");
const PORT = process.env.PORT || 3000;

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

const sessionMiddleware = session({
 secret: process.env.SESSION_SECRET || "dev-only-change-this-secret",
 resave: false,
 saveUninitialized: false,
 cookie: { httpOnly: true, sameSite: "lax", secure: false, maxAge: 7*24*60*60*1000 }
});
app.use(express.json());
app.use(sessionMiddleware);
app.use(express.static(path.join(__dirname, "public")));

const publicUser = u => ({ id: u.id, username: u.username });
const getUser = id => db.prepare("SELECT id, username FROM users WHERE id=?").get(id);

app.post("/api/register", async (req,res) => {
 const username = String(req.body.username || "").trim();
 const password = String(req.body.password || "");
 if (!/^[a-zA-Z0-9_]{3,20}$/.test(username)) return res.status(400).json({error:"İstifadəçi adı 3–20 simvol olmalı, yalnız hərf, rəqəm və _ istifadə etməlidir."});
 if (password.length < 8) return res.status(400).json({error:"Şifrə ən azı 8 simvol olmalıdır."});
 try {
  const hash = await bcrypt.hash(password, 12);
  const result = db.prepare("INSERT INTO users(username,password_hash) VALUES(?,?)").run(username, hash);
  req.session.userId = result.lastInsertRowid;
  res.json({user: publicUser(getUser(req.session.userId))});
 } catch { res.status(409).json({error:"Bu istifadəçi adı artıq mövcuddur."}); }
});
app.post("/api/login", async (req,res) => {
 const username = String(req.body.username || "").trim();
 const password = String(req.body.password || "");
 const row = db.prepare("SELECT * FROM users WHERE username=? COLLATE NOCASE").get(username);
 if (!row || !(await bcrypt.compare(password,row.password_hash))) return res.status(401).json({error:"İstifadəçi adı və ya şifrə yanlışdır."});
 req.session.userId = row.id;
 res.json({user:publicUser(row)});
});
app.post("/api/logout",(req,res)=>req.session.destroy(()=>res.json({ok:true})));
app.get("/api/me",(req,res)=>res.json({user:req.session.userId ? publicUser(getUser(req.session.userId)) : null}));
app.get("/api/users",(req,res)=>{
 if (!req.session.userId) return res.status(401).json({error:"Giriş tələb olunur."});
 const users = db.prepare("SELECT id,username FROM users WHERE id != ? ORDER BY username LIMIT 100").all(req.session.userId);
 res.json({users});
});
app.get("/api/history/:room",(req,res)=>{
 if (!req.session.userId) return res.status(401).json({error:"Giriş tələb olunur."});
 const room = String(req.params.room).slice(0,30);
 const rows = db.prepare(`SELECT m.id,m.sender_id,m.body,m.created_at,u.username FROM messages m JOIN users u ON u.id=m.sender_id WHERE m.room=? AND m.recipient_id IS NULL ORDER BY m.id DESC LIMIT 60`).all(room).reverse();
 res.json({messages:rows});
});
app.get("/api/private/:id",(req,res)=>{
 if (!req.session.userId) return res.status(401).json({error:"Giriş tələb olunur."});
 const other = Number(req.params.id), me = req.session.userId;
 const rows = db.prepare(`SELECT m.id,m.body,m.created_at,m.sender_id,u.username FROM messages m JOIN users u ON u.id=m.sender_id WHERE (m.sender_id=? AND m.recipient_id=?) OR (m.sender_id=? AND m.recipient_id=?) ORDER BY m.id DESC LIMIT 60`).all(me,other,other,me).reverse();
 res.json({messages:rows});
});

const wrap = middleware => (socket,next) => middleware(socket.request,{},next);
io.use(wrap(sessionMiddleware));
io.use((socket,next)=> socket.request.session?.userId ? next() : next(new Error("Giriş tələb olunur.")));
io.on("connection", socket => {
 const userId = socket.request.session.userId;
 const user = getUser(userId);
 socket.join("room:general");
 socket.on("join-room", room => {
  if (["general","music","dating","games"].includes(room)) socket.join("room:"+room);
 });
 socket.on("room-message", ({room,body}) => {
  if (!["general","music","dating","games"].includes(room)) return;
  body = String(body || "").trim().slice(0,500);
  if (!body) return;
  const result = db.prepare("INSERT INTO messages(sender_id,room,body) VALUES(?,?,?)").run(userId,room,body);
  io.to("room:"+room).emit("room-message",{id:result.lastInsertRowid,room, sender_id:userId,username:user.username,body,created_at:new Date().toISOString()});
 });
 socket.on("private-message", ({to,body}) => {
  const recipientId = Number(to);
  body = String(body || "").trim().slice(0,500);
  if (!Number.isInteger(recipientId) || recipientId === userId || !body || !getUser(recipientId)) return;
  const result = db.prepare("INSERT INTO messages(sender_id,recipient_id,body) VALUES(?,?,?)").run(userId,recipientId,body);
  const payload = {id:result.lastInsertRowid,from:userId,username:user.username,body,created_at:new Date().toISOString()};
  io.to("user:"+recipientId).emit("private-message",payload);
  socket.emit("private-message",payload);
 });
 socket.join("user:"+userId);
});
server.listen(PORT,()=>console.log(`ChatBaku işləyir: http://localhost:${PORT}`));
