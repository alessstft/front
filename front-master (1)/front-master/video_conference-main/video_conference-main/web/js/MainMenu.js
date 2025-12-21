// Главный экран
const btnRegisterMain = document.getElementById("btn-register-main");
const btnLoginMain = document.getElementById("btn-login-main");

const API_BASE = window.location.origin + "/api/v1";

// Сохранение токенов в localStorage
function saveTokens(accessToken, refreshToken) {
  localStorage.setItem("accessToken", accessToken);
  localStorage.setItem("refreshToken", refreshToken);
}

function getAccessToken() {
  return localStorage.getItem("accessToken");
}

btnRegisterMain.addEventListener("click", () => {
  window.location.href = "CreateRoom.html";
});

btnLoginMain.addEventListener("click", async () => {
  const token = getAccessToken();
  if (token) {
    showRoomChoiceModal();
  } else {
    await showLoginModal();
  }
});

function showLoginModal() {
  return new Promise((resolve) => {
    const backdrop = document.createElement("div");
    backdrop.className = "modal-backdrop";
    backdrop.innerHTML = `
      <div class="modal">
        <div class="modal-title">Вход в систему</div>
        <div class="modal-sub">Введите ваши данные для входа</div>
        <input id="login-email" class="modal-input" type="email" placeholder="Email" />
        <input id="login-password" class="modal-input" type="password" placeholder="Пароль" style="margin-top: 10px" />
        <div class="modal-actions">
          <button class="modal-btn modal-btn--ghost" id="login-cancel">Отмена</button>
          <button class="modal-btn modal-btn--primary" id="login-confirm">Войти</button>
        </div>
      </div>
    `;
    document.body.appendChild(backdrop);

    const emailInput = document.getElementById("login-email");
    const passwordInput = document.getElementById("login-password");
    const cancelBtn = document.getElementById("login-cancel");
    const confirmBtn = document.getElementById("login-confirm");

    emailInput.focus();

    cancelBtn.addEventListener("click", () => {
      backdrop.remove();
      resolve(false);
    });

    confirmBtn.addEventListener("click", async () => {
      const email = emailInput.value.trim();
      const password = passwordInput.value;

      if (!email || !password) {
        alert("Заполните все поля");
        return;
      }

      try {
        const response = await fetch(`${API_BASE}/auth/login`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email, password }),
        });

        if (!response.ok) {
          const error = await response.json();
          alert("Ошибка входа: " + (error.error || "Неверные данные"));
          return;
        }

        const data = await response.json();
        saveTokens(data.access_token, data.refresh_token);
        backdrop.remove();
        resolve(true);
        showRoomChoiceModal();
      } catch (error) {
        console.error("Login error:", error);
        alert("Ошибка подключения к серверу");
      }
    });

    emailInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        passwordInput.focus();
      }
    });

    passwordInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        confirmBtn.click();
      }
    });
  });
}

// Модальное окно выбора: создать комнату или войти по ID
function showRoomChoiceModal() {
  const backdrop = document.createElement("div");
  backdrop.className = "modal-backdrop";
  backdrop.innerHTML = `
    <div class="modal">
      <div class="modal-title">Что вы хотите сделать?</div>
      <div class="modal-sub">Создайте новую комнату или введите ID существующей комнаты</div>
      <input id="room-choice-id" class="modal-input" placeholder="ID комнаты (UUID)" />
      <div class="modal-actions">
        <button class="modal-btn modal-btn--ghost" id="room-choice-create">Создать комнату</button>
        <button class="modal-btn modal-btn--primary" id="room-choice-join">Войти по ID</button>
      </div>
    </div>
  `;
  document.body.appendChild(backdrop);

  const input = document.getElementById("room-choice-id");
  const createBtn = document.getElementById("room-choice-create");
  const joinBtn = document.getElementById("room-choice-join");

  createBtn.addEventListener("click", () => {
    backdrop.remove();
    window.location.href = "room.html";
  });

  joinBtn.addEventListener("click", () => {
    const roomId = input.value.trim();
    if (!roomId) {
      alert("Введите ID комнаты");
      return;
    }
    backdrop.remove();
    window.location.href = `room.html?room=${encodeURIComponent(roomId)}`;
  });

  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      joinBtn.click();
    }
  });
}

