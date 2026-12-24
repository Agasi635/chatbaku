const $ = id => document.getElementById(id);
let mode = "login";
let socket = null;
let currentRoom = "general";
let privateUser = null;
let me = null;

function setMode(next) {
  mode = next;
  $("loginTab").classList.toggle("active", mode === "login");
  $("registerTab").classList.toggle("active", mode === "register");
  $("authSubmit").textContent = mode === "login" ? "Daxil ol" : "Qeydiyyatdan keç";
  $("password").autocomplete = mode === "login" ? "current-password" : "new-password";
  $("authNotice").textContent = "";
}

$("loginTab").addEventListener("click", () => setMode("login"));
$("registerTab").addEventListener("click", () => setMode("register"));

async function api(url, options = {}) {
  const response = await fetch(url, {
    credentials: "same-origin",
    headers: { "Content-Type": "application/json", ...(options.headers || {}) },
    ...options
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "Xəta baş verdi.");
  return data;
}

$("authForm").addEventListener("submit", async event => {
  event.preventDefault();
  $("authSubmit").disabled = true;
  $("authNotice").textContent = "";
  try {
    const data = await api(`/api/${mode}`, {
      method: "POST",
      body: JSON.stringify({
        username: $("username").value,
        password: $("password").value
      })
    });
    me = data.user;
    showChat();
  } catch (err) {
    $("authNotice").textContent = err.message;
  } finally {
    $("authSubmit").disabled = false;
  }
});

function showChat() {
  $("authView").classList.add("hidden");
  $("chatView").classList.remove("hidden");
  $("myName").textContent = me.username;
  $("myAvatar").textContent = me.username[0].toUpperCase();
  connectSocket();
  loadUsers();
  openRoom("general");
}

function connectSocket() {
  if (socket) socket.disconnect();
  socket = io();
  socket.on("connect_error", err => console.error("Socket bağlantısı:", err.message));
  socket.on("room-message", message => {
    if (!privateUser && message.room === currentRoom) renderMessage(message);
  });
  socket.on("private-message", message => {
    if (privateUser && (message.from === privateUser.id || message.sender_id === privateUser.id)) {
      renderMessage(message);
    }
    loadUsers();
  });
}

async function loadUsers() {
  try {
    const data = await api("/api/users");
    $("usersList").replaceChildren();
    data.users.forEach(user => {
      const button = document.createElement("button");
      button.className = "user-item";
      button.innerHTML = '<span class="user-dot"></span>';
      const name = document.createElement("span");
      name.textContent = user.username;
      button.appendChild(name);
      button.addEventListener("click", () => openPrivate(user));
      $("usersList").appendChild(button);
    });
  } catch (err) {
    console.error(err);
  }
}

function clearMessages() {
  $("messages").replaceChildren();
}

function renderMessage(message) {
  const empty = $("messages").querySelector(".empty");
  if (empty) empty.remove();

  const item = document.createElement("article");
  item.className = "message" + (message.sender_id === me.id || message.from === me.id ? " mine" : "");

  const sender = document.createElement("b");
  sender.textContent = message.username || "İstifadəçi";
  const body = document.createElement("p");
  body.textContent = message.body;
  const time = document.createElement("time");
  const date = new Date(message.created_at);
  time.textContent = Number.isNaN(date.getTime()) ? "" : date.toLocaleTimeString("az-AZ", {hour:"2-digit", minute:"2-digit"});

  item.append(sender, body, time);
  $("messages").appendChild(item);
  $("messages").scrollTop = $("messages").scrollHeight;
}

function showEmpty(text) {
  clearMessages();
  const el = document.createElement("div");
  el.className = "empty";
  el.textContent = text;
  $("messages").appendChild(el);
}

async function openRoom(room) {
  privateUser = null;
  currentRoom = room;
  document.querySelectorAll(".room").forEach(button => {
    button.classList.toggle("active", button.dataset.room === room);
  });
  const labels = {general:"Ümumi söhbət", music:"Musiqi", dating:"Tanışlıq", games:"Oyunlar"};
  $("chatTitle").textContent = labels[room];
  $("chatSubtitle").textContent = "Bu otaqdakı hər kəslə söhbət et";
  if (socket) socket.emit("join-room", room);
  showEmpty("Mesajlar yüklənir...");
  try {
    const data = await api(`/api/history/${room}`);
    clearMessages();
    if (!data.messages.length) showEmpty("İlk mesajı sən yaz! 👋");
    data.messages.forEach(renderMessage);
  } catch (err) {
    showEmpty(err.message);
  }
}

async function openPrivate(user) {
  privateUser = user;
  document.querySelectorAll(".room").forEach(button => button.classList.remove("active"));
  $("chatTitle").textContent = user.username;
  $("chatSubtitle").textContent = "Şəxsi söhbət";
  showEmpty("Mesajlar yüklənir...");
  try {
    const data = await api(`/api/private/${user.id}`);
    clearMessages();
    if (!data.messages.length) showEmpty("Şəxsi söhbətə salamla başla! 👋");
    data.messages.forEach(renderMessage);
  } catch (err) {
    showEmpty(err.message);
  }
}

document.querySelectorAll(".room").forEach(button => {
  button.addEventListener("click", () => openRoom(button.dataset.room));
});

$("messageForm").addEventListener("submit", event => {
  event.preventDefault();
  const body = $("messageInput").value.trim();
  if (!body || !socket || !socket.connected) return;
  if (privateUser) {
    socket.emit("private-message", { to: privateUser.id, body });
  } else {
    socket.emit("room-message", { room: currentRoom, body });
  }
  $("messageInput").value = "";
  $("messageInput").focus();
});

$("logoutBtn").addEventListener("click", async () => {
  try { await api("/api/logout", { method: "POST" }); } catch (err) { console.error(err); }
  if (socket) socket.disconnect();
  location.reload();
});

(async function init() {
  try {
    const data = await api("/api/me");
    if (data.user) {
      me = data.user;
      showChat();
    }
  } catch (err) {
    console.error(err);
  }
})();