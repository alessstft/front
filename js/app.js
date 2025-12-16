// Базовые элементы экранов
const screenMain = document.getElementById("screen-main");
const screenRegister = document.getElementById("screen-register");
const screenRoom = document.getElementById("screen-room");

// Главный экран
const btnRegisterMain = document.getElementById("btn-register-main");
const btnLoginMain = document.getElementById("btn-login-main");
const linkJoinPanel = document.getElementById("link-join-panel");

// Регистрация
const btnBack = document.getElementById("btn-back");
const btnNext = document.getElementById("btn-next");
const nameInput = document.getElementById("input-name");
const btnMic = document.getElementById("btn-mic");
const btnCamera = document.getElementById("btn-camera");

// Комната: режимы
const roomBanner = document.getElementById("banner-room");
const viewDefault = document.getElementById("room-view-default");
const viewChat = document.getElementById("room-view-chat");
const viewScreen = document.getElementById("room-view-screen");

const btnRoomMic = document.getElementById("room-mic");
const btnRoomCamera = document.getElementById("room-camera");
const btnRoomScreen = document.getElementById("room-screen");
const btnRoomChat = document.getElementById("room-chat");
const btnRoomLeave = document.getElementById("room-leave");

// Чат
const chatMessages = document.getElementById("chat-messages");
const chatInput = document.getElementById("chat-input");
const chatSend = document.getElementById("chat-send");

let currentModal = null;
let room = null; // LiveKit Room
let isMicEnabled = false;
let isCameraEnabled = false;
let currentRoomView = "default"; // 'default' | 'chat' | 'screen'

// Пример базовых URL для Go API / WebSocket
const API_BASE = "http://localhost:8080/api";
const WS_URL = "ws://localhost:8080/ws";

function showScreen(id) {
  [screenMain, screenRegister, screenRoom].forEach((el) => {
    if (!el) return;
    el.classList.toggle("hidden", el.id !== id);
  });
}

function setRoomView(mode) {
  currentRoomView = mode;
  viewDefault.classList.toggle("hidden", mode !== "default");
  viewChat.classList.toggle("hidden", mode !== "chat");
  viewScreen.classList.toggle("hidden", mode !== "screen");

  btnRoomChat.classList.toggle("small-rect--active", mode === "chat");
  btnRoomScreen.classList.toggle("small-rect--active", mode === "screen");
}

function openModal(title, subtitle) {
  closeModal();
  const backdrop = document.createElement("div");
  backdrop.className = "modal-backdrop";
  backdrop.innerHTML = `
    <div class="modal">
      <div class="modal-title">${title}</div>
      ${
        subtitle
          ? `<div class="modal-sub">${subtitle}</div>`
          : "<div class='modal-sub'>&nbsp;</div>"
      }
      <div class="modal-spinner"></div>
    </div>
  `;
  document.body.appendChild(backdrop);
  currentModal = backdrop;
}

function closeModal() {
  if (currentModal) {
    currentModal.remove();
    currentModal = null;
  }
}

function updateNextButtonState() {
  const hasName = nameInput.value.trim().length > 0;
  btnNext.classList.toggle("enabled", hasName);
  btnNext.disabled = !hasName;
}

nameInput.addEventListener("input", updateNextButtonState);
updateNextButtonState();

btnRegisterMain.addEventListener("click", () => {
  showScreen("screen-register");
});

btnLoginMain.addEventListener("click", async () => {
  await enterRoomFlow({ from: "main-login" });
});

// Вход по ссылке / ID комнаты
linkJoinPanel.addEventListener("click", () => {
  if (currentModal) return;

  const backdrop = document.createElement("div");
  backdrop.className = "modal-backdrop";
  backdrop.innerHTML = `
    <div class="modal">
      <div class="modal-title">Вход в комнату</div>
      <div class="modal-sub">Введите ID комнаты, полученный по ссылке</div>
      <input id="join-room-id" class="modal-input" placeholder="Например, room-123" />
      <div class="modal-actions">
        <button class="modal-btn modal-btn--ghost" id="join-cancel">Отмена</button>
        <button class="modal-btn modal-btn--primary" id="join-confirm">Войти</button>
      </div>
    </div>
  `;
  document.body.appendChild(backdrop);
  currentModal = backdrop;

  const input = document.getElementById("join-room-id");
  const cancelBtn = document.getElementById("join-cancel");
  const confirmBtn = document.getElementById("join-confirm");

  input.focus();

  cancelBtn.addEventListener("click", () => closeModal());
  confirmBtn.addEventListener("click", async () => {
    const id = input.value.trim();
    if (!id) return;
    closeModal();
    await enterRoomFlow({ from: "link", roomId: id });
  });

  input.addEventListener("keydown", async (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      confirmBtn.click();
    }
  });
});

btnBack.addEventListener("click", () => {
  showScreen("screen-main");
});

btnNext.addEventListener("click", async () => {
  if (btnNext.disabled) return;
  await enterRoomFlow({ from: "register" });
});

function toggleMediaButton(btn, flagName) {
  const newState = !window[flagName];
  window[flagName] = newState;
  btn.classList.toggle("active", newState);
}

btnMic.addEventListener("click", () => toggleMediaButton(btnMic, "isMicEnabled"));
btnCamera.addEventListener("click", () =>
  toggleMediaButton(btnCamera, "isCameraEnabled")
);

// Режимы комнаты
btnRoomChat.addEventListener("click", () => {
  if (currentRoomView === "chat") {
    setRoomView("default");
  } else {
    setRoomView("chat");
  }
});

btnRoomScreen.addEventListener("click", () => {
  if (currentRoomView === "screen") {
    setRoomView("default");
  } else {
    setRoomView("screen");
  }
});

// Простая имитация отправки сообщений
chatSend.addEventListener("click", () => {
  const text = chatInput.value.trim();
  if (!text) return;
  appendChatMessage({ author: "Я", text, me: true });
  chatInput.value = "";

  // Пример запроса к Go API (можно заменить на реальный endpoint)
  // fetch(`${API_BASE}/chat/send`, {
  //   method: "POST",
  //   headers: { "Content-Type": "application/json" },
  //   body: JSON.stringify({ message: text }),
  // });
});

chatInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    chatSend.click();
  }
});

function appendChatMessage({ author, text, me }) {
  const div = document.createElement("div");
  div.className = `chat-message ${me ? "chat-message--me" : "chat-message--guest"}`;
  div.innerHTML = `<div class="chat-author">${author}</div><div>${text}</div>`;
  chatMessages.appendChild(div);
  chatMessages.scrollTop = chatMessages.scrollHeight;
}

async function enterRoomFlow({ from, roomId }) {
  openModal("Создание комнаты…", "Пожалуйста, подождите пару секунд");

  await new Promise((r) => setTimeout(r, 1000));

  showScreen("screen-room");
  roomBanner.textContent = "Пытаемся подключиться к комнате…";
  setRoomView("default");

  try {
    // Пример запросов данных о комнате из Go API
    // let data;
    // if (roomId) {
    //   const resp = await fetch(`${API_BASE}/room/join?id=${encodeURIComponent(roomId)}`);
    //   data = await resp.json();
    // } else {
    //   const resp = await fetch(`${API_BASE}/room/create`, { method: "POST" });
    //   data = await resp.json();
    // }
    // const token = data.livekitToken;
    // const url = data.livekitUrl; // wss://...

    if (window.LivekitClient) {
      // Здесь можно подключиться к LiveKit, используя токен/URL с вашего API:
      // const { Room, createLocalTracks } = LivekitClient;
      // room = new Room();
      // await room.connect(url, token);
      // const tracks = await createLocalTracks({ audio: true, video: true });
      // tracks.forEach((t) => room.localParticipant.publishTrack(t));
    }

    // Инициализация WebSocket-сигналинга (пример)
    // const ws = new WebSocket(WS_URL);
    // ws.onmessage = (ev) => { ...обработка сигналинга WebRTC... };

    roomBanner.textContent = "Вы подключены к комнате";

    // Демонстрационное сообщение в чате
    appendChatMessage({ author: "Гость", text: "Привет!", me: false });
  } catch (e) {
    console.error("LiveKit / API connect error:", e);
    roomBanner.textContent = "Не удалось подключиться к комнате";
  } finally {
    closeModal();
  }
}

btnRoomLeave.addEventListener("click", () => {
  if (room) {
    try {
      room.disconnect();
    } catch (e) {
      console.warn(e);
    }
    room = null;
  }
  showScreen("screen-main");
});

// Подсветка нажатых кнопок по всему приложению
function setupButtonHighlighting() {
  const clickableSelectors = [
    "button",
    ".panel--button",
    ".media-button",
    ".circle-btn",
    ".small-rect",
  ];

  const clickableEls = document.querySelectorAll(clickableSelectors.join(","));

  clickableEls.forEach((el) => {
    el.addEventListener("click", () => {
      clickableEls.forEach((b) => b.classList.remove("btn-highlighted"));
      el.classList.add("btn-highlighted");
    });
  });
}

// Инициализация подсветки после первого рендера
setupButtonHighlighting();
