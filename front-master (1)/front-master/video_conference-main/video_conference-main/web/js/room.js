// Комната видеоконференции с LiveKit
const roomBanner = document.getElementById("banner-room");
const roomSubtitle = document.getElementById("room-subtitle");
const viewDefault = document.getElementById("room-view-default");
const viewChat = document.getElementById("room-view-chat");
const viewScreen = document.getElementById("room-view-screen");

const btnRoomMic = document.getElementById("room-mic");
const btnRoomCamera = document.getElementById("room-camera");
const btnRoomScreen = document.getElementById("room-screen");
const btnRoomChat = document.getElementById("room-chat");
const btnRoomLeave = document.getElementById("room-leave");
const btnRoomSettings = document.getElementById("room-settings");

// Элементы модального окна выбора устройств
const deviceSettingsModal = document.getElementById("device-settings-modal");
const cameraSelect = document.getElementById("camera-select");
const microphoneSelect = document.getElementById("microphone-select");
const speakerSelect = document.getElementById("speaker-select");
const deviceSettingsCancel = document.getElementById("device-settings-cancel");
const deviceSettingsApply = document.getElementById("device-settings-apply");

const chatMessages = document.getElementById("chat-messages");
const chatInput = document.getElementById("chat-input");
const chatSend = document.getElementById("chat-send");
const copyRoomIdBtn = document.getElementById("copy-room-id-btn");

// Элементы для видео
const localVideoElement = document.getElementById("local-video");
const remoteVideoElement = document.getElementById("remote-video");
const localVideoChatElement = document.getElementById("local-video-chat");
const remoteVideoChatElement = document.getElementById("remote-video-chat");
const localVideoScreenElement = document.getElementById("local-video-screen");
const remoteVideoScreenElement = document.getElementById("remote-video-screen");
const screenShareVideoElement = document.getElementById("screen-share-video");

const API_BASE = window.location.origin + "/api/v1";
let currentRoomId = null;

let room = null;
let localVideoTrack = null;
let localAudioTrack = null;
let screenTrack = null;
let isMicEnabled = false;
let isCameraEnabled = false;
let isScreenSharing = false;
let currentRoomView = "default";

// Server-side screen sharing WebRTC
let serverScreenSharePC = null;
let serverScreenSharePeerId = null;

// Выбранные устройства
let selectedCameraId = null;
let selectedMicrophoneId = null;
let selectedSpeakerId = null;

// Список доступных устройств
let availableDevices = {
  videoInputs: [],
  audioInputs: [],
  audioOutputs: []
};

// Хранилище для треков удаленных участников
const remoteParticipants = new Map(); // participant.identity -> { videoTrack, audioTrack, element }

// Получение токена из localStorage
function getAccessToken() {
  return localStorage.getItem("accessToken");
}

// Функция для получения LiveKit SDK из различных источников
function getLiveKitSDK() {
  // Проверяем все возможные варианты глобальной переменной
  if (typeof window !== "undefined") {
    // UMD версия обычно экспортирует как window.LiveKitClient
    if (window.LiveKitClient) {
      if (window.LiveKitClient.Room) {
        return window.LiveKitClient;
      }
      // Проверяем, может быть это объект с другими свойствами
      if (window.LiveKitClient.default && window.LiveKitClient.default.Room) {
        return window.LiveKitClient.default;
      }
    }
    if (window.LiveKit && window.LiveKit.Room) {
      return window.LiveKit;
    }
    if (window.livekit && window.livekit.Room) {
      return window.livekit;
    }
    // Проверяем все свойства window, которые могут содержать LiveKit
    for (const key in window) {
      if (key.toLowerCase().includes('livekit')) {
        const obj = window[key];
        if (obj && typeof obj === 'object' && obj.Room) {
          console.log("Найден LiveKit SDK в window." + key);
          return obj;
        }
        if (obj && typeof obj === 'object' && obj.default && obj.default.Room) {
          console.log("Найден LiveKit SDK в window." + key + ".default");
          return obj.default;
        }
      }
    }
  }

  // Проверяем глобальные переменные без window (в строгом режиме это может не работать)
  try {
    if (typeof LiveKitClient !== "undefined") {
      if (LiveKitClient.Room) {
        return LiveKitClient;
      }
      if (LiveKitClient.default && LiveKitClient.default.Room) {
        return LiveKitClient.default;
      }
    }
    if (typeof LiveKit !== "undefined" && LiveKit.Room) {
      return LiveKit;
    }
  } catch (e) {
    // Игнорируем ошибки в строгом режиме
  }

  return null;
}

// Инициализация комнаты
async function initRoom() {
  const token = getAccessToken();
  if (!token) {
    alert("Необходимо войти в систему");
    window.location.href = "MainMenu.html";
    return;
  }

  // Получение параметров комнаты из URL
  const urlParams = new URLSearchParams(window.location.search);
  const roomId = urlParams.get("room");

  try {
    roomBanner.textContent = "Подключение к комнате...";
    roomSubtitle.textContent = "Подключаемся...";

    let roomData;
    if (roomId) {
      // Присоединение к существующей комнате
      const joinResponse = await fetch(`${API_BASE}/rooms/${roomId}/join`, {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ display_name: "User" }),
      });

      if (!joinResponse.ok) {
        const error = await joinResponse.json().catch(() => ({}));
        if (joinResponse.status === 404) {
          throw new Error("Комната не найдена. Проверьте правильность ID комнаты.");
        }
        throw new Error(error.error || "Не удалось присоединиться к комнате");
      }

      roomData = await joinResponse.json();
      currentRoomId = roomId;
    } else {
      // Создание новой комнаты
      const createResponse = await fetch(`${API_BASE}/rooms`, {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          title: "Новая комната",
          max_participants: 10,
        }),
      });

      if (!createResponse.ok) {
        const error = await createResponse.json().catch(() => ({}));
        const errorMessage = error.error || "Не удалось создать комнату";
        console.error("Room creation failed:", errorMessage);
        throw new Error(errorMessage);
      }

      roomData = await createResponse.json();
      currentRoomId = roomData.id;
    }

    // Получение LiveKit токена
    const tokenResponse = await fetch(`${API_BASE}/rooms/${currentRoomId}/media/token`, {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ display_name: "User" }),
    });

    if (!tokenResponse.ok) {
      const errorText = await tokenResponse.text();
      console.error("Ошибка получения токена:", errorText);
      throw new Error("Не удалось получить токен для подключения: " + errorText);
    }

    const tokenData = await tokenResponse.json();
    console.log("Ответ от сервера (tokenData):", {
      hasToken: !!tokenData.token,
      hasUrl: !!tokenData.url,
      tokenLength: tokenData.token ? tokenData.token.length : 0,
      url: tokenData.url,
      allKeys: Object.keys(tokenData)
    });

    let { token: livekitToken, url: livekitUrl } = tokenData;

    // Валидация и нормализация URL
    if (!livekitUrl) {
      console.error("URL не получен от сервера. Полный ответ:", tokenData);
      // Пробуем использовать дефолтный URL
      livekitUrl = "ws://localhost:7880";
      console.warn("Используем дефолтный URL:", livekitUrl);
    }

    // Преобразуем внутренний Docker URL в публичный для браузера
    // ws://livekit:7880 -> ws://localhost:7880
    // Также обрабатываем случаи с различными форматами
    if (livekitUrl.includes("livekit:7880")) {
      // Сохраняем протокол (ws/wss)
      if (livekitUrl.startsWith("wss://")) {
        livekitUrl = livekitUrl.replace("livekit:7880", "localhost:7880");
      } else if (livekitUrl.startsWith("https://")) {
        livekitUrl = livekitUrl.replace("https://livekit:7880", "wss://localhost:7880");
      } else if (livekitUrl.startsWith("http://")) {
        livekitUrl = livekitUrl.replace("http://livekit:7880", "ws://localhost:7880");
      } else {
        livekitUrl = livekitUrl.replace("livekit:7880", "localhost:7880");
        // Если нет протокола, добавляем ws://
        if (!livekitUrl.startsWith("ws://") && !livekitUrl.startsWith("wss://")) {
          livekitUrl = "ws://" + livekitUrl;
        }
      }
      console.log("URL преобразован для браузера:", livekitUrl);
    }

    // Убеждаемся, что URL имеет правильный формат
    if (!livekitUrl.startsWith("ws://") && !livekitUrl.startsWith("wss://")) {
      livekitUrl = "ws://" + livekitUrl;
      console.log("Добавлен протокол ws://:", livekitUrl);
    }

    // Проверяем, что URL валидный
    try {
      new URL(livekitUrl);
      console.log("Итоговый LiveKit URL валиден:", livekitUrl);
    } catch (e) {
      console.error("Невалидный URL LiveKit после преобразований:", livekitUrl, e);
      // Используем дефолтный URL если текущий невалидный
      livekitUrl = "ws://localhost:7880";
      console.warn("Используем дефолтный URL из-за ошибки валидации:", livekitUrl);
    }

    console.log("Подключение к LiveKit:", livekitUrl);

    // Подключение к LiveKit
    // Получаем LiveKit SDK (должен быть уже загружен)
    const LiveKit = getLiveKitSDK();

    if (!LiveKit || !LiveKit.Room) {
      // Детальная диагностика
      console.error("=== ДИАГНОСТИКА LiveKit SDK ===");
      console.error("window.LiveKit:", window.LiveKit);
      console.error("window.LiveKitClient:", window.LiveKitClient);
      console.error("typeof LiveKitClient:", typeof LiveKitClient);
      console.error("typeof LiveKit:", typeof LiveKit);

      const allGlobals = Object.keys(window).filter(k =>
        k.toLowerCase().includes('livekit') ||
        k.toLowerCase().includes('room') ||
        k.toLowerCase().includes('track')
      );
      console.error("Все глобальные переменные с 'livekit', 'room', 'track':", allGlobals);

      // Проверяем, загружен ли скрипт вообще
      const scripts = Array.from(document.querySelectorAll('script')).map(s => s.src);
      console.error("Загруженные скрипты:", scripts);

      throw new Error("LiveKit SDK не загружен. Проверьте консоль браузера для деталей.");
    }

    console.log("Используем LiveKit SDK:", LiveKit);
    console.log("Доступные экспорты в LiveKit:", Object.keys(LiveKit).slice(0, 30));

    // Получаем необходимые классы и функции из SDK
    const Room = LiveKit.Room || (LiveKit.default && LiveKit.default.Room);
    const createLocalAudioTrack = LiveKit.createLocalAudioTrack || (LiveKit.default && LiveKit.default.createLocalAudioTrack);
    const createLocalVideoTrack = LiveKit.createLocalVideoTrack || (LiveKit.default && LiveKit.default.createLocalVideoTrack);
    const createLocalScreenTracks = LiveKit.createLocalScreenTracks || (LiveKit.default && LiveKit.default.createLocalScreenTracks);

    if (!Room) {
      throw new Error("Room класс не найден в LiveKit SDK. Доступные ключи: " + Object.keys(LiveKit).join(", "));
    }

    if (!createLocalAudioTrack || !createLocalVideoTrack) {
      throw new Error("Функции создания треков не найдены в LiveKit SDK");
    }

    // Сохраняем функции для использования в других местах
    window.LiveKitClient = {
      Room,
      createLocalAudioTrack,
      createLocalVideoTrack,
      createLocalScreenTracks,
      DataPacket_Kind: LiveKit.DataPacket_Kind || (LiveKit.default && LiveKit.default.DataPacket_Kind)
    };

    room = new Room();

    // Обработчики событий
    room.on("trackSubscribed", handleTrackSubscribed);
    room.on("trackUnsubscribed", handleTrackUnsubscribed);
    room.on("trackMuted", handleTrackMuted);
    room.on("trackUnmuted", handleTrackUnmuted);
    room.on("dataReceived", handleDataReceived);
    room.on("participantConnected", handleParticipantConnected);
    room.on("participantDisconnected", handleParticipantDisconnected);
    room.on("localTrackPublished", handleLocalTrackPublished);
    room.on("localTrackUnpublished", handleLocalTrackUnpublished);

    // Подключение к комнате
    console.log("Подключение к LiveKit комнате:", {
      url: livekitUrl,
      tokenLength: livekitToken ? livekitToken.length : 0,
      roomName: room ? "уже создан" : "будет создан"
    });

    try {
      await room.connect(livekitUrl, livekitToken);
      console.log("Успешно подключено к LiveKit комнате");
    } catch (connectError) {
      console.error("Ошибка подключения к LiveKit:", connectError);
      console.error("URL:", livekitUrl);
      console.error("Токен (первые 50 символов):", livekitToken ? livekitToken.substring(0, 50) : "отсутствует");
      throw connectError;
    }

    // window.LiveKitClient уже установлен выше, не нужно дублировать

    // Получение медиа-настроек из localStorage
    const micEnabled = localStorage.getItem("micEnabled") === "true";
    const cameraEnabled = localStorage.getItem("cameraEnabled") === "true";

    // Загружаем список устройств перед публикацией треков
    await loadAvailableDevices();

    // Публикация локальных треков
    await publishLocalTracks(micEnabled, cameraEnabled);

    // Обновляем layout после подключения
    updateRoomLayout();

    roomBanner.textContent = `Подключено к комнате`;
    roomSubtitle.textContent = `ID: ${currentRoomId}`;

    // Подсказка с ID комнаты на кнопке участников
    const participantsBtn = document.getElementById("room-participants");
    if (participantsBtn && currentRoomId) {
      participantsBtn.setAttribute("data-tip", `ID комнаты: ${currentRoomId}`);
    }

    // Показываем кнопку копирования ID комнаты
    if (copyRoomIdBtn && currentRoomId) {
      copyRoomIdBtn.style.display = "flex";
    }

    // Однократное модальное окно с ID комнаты для создателя (если не было roomId в URL)
    if (!roomId && currentRoomId) {
      showRoomIdModal(currentRoomId);
    }
  } catch (error) {
    console.error("Room init error:", error);
    roomBanner.textContent = "Ошибка подключения к комнате";
    roomSubtitle.textContent = error.message;
    alert("Не удалось подключиться к комнате: " + error.message);
  }
}

async function publishLocalTracks(audioEnabled, videoEnabled) {
  try {
    const { createLocalAudioTrack, createLocalVideoTrack } = window.LiveKitClient || {};
    if (!createLocalAudioTrack || !createLocalVideoTrack) {
      console.error("LiveKit functions not available");
      return;
    }

    // Загружаем устройства если еще не загружены
    if (availableDevices.videoInputs.length === 0 && availableDevices.audioInputs.length === 0) {
      await loadAvailableDevices();
    }

    if (audioEnabled) {
      try {
        const audioOptions = {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        };

        // Используем выбранный микрофон если указан
        if (selectedMicrophoneId) {
          audioOptions.deviceId = { exact: selectedMicrophoneId };
        }

        localAudioTrack = await createLocalAudioTrack(audioOptions);
        await room.localParticipant.publishTrack(localAudioTrack);
        isMicEnabled = true;
        updateMicButton();
      } catch (error) {
        console.error("Error creating audio track:", error);
        // Пробуем без указания устройства
        try {
          localAudioTrack = await createLocalAudioTrack({
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          });
          await room.localParticipant.publishTrack(localAudioTrack);
          isMicEnabled = true;
          updateMicButton();
        } catch (retryError) {
          console.error("Error creating audio track (retry):", retryError);
        }
      }
    }

    if (videoEnabled) {
      try {
        const videoOptions = {
          resolution: { width: 1280, height: 720 },
        };

        // Используем выбранную камеру если указана
        if (selectedCameraId) {
          videoOptions.deviceId = { exact: selectedCameraId };
        } else {
          videoOptions.facingMode = "user";
        }

        localVideoTrack = await createLocalVideoTrack(videoOptions);
        await room.localParticipant.publishTrack(localVideoTrack);
        attachLocalVideoTrack(localVideoTrack);
        isCameraEnabled = true;
        updateCameraButton();
      } catch (error) {
        console.error("Error creating video track:", error);
        // Пробуем без указания устройства
        try {
          localVideoTrack = await createLocalVideoTrack({
            resolution: { width: 1280, height: 720 },
            facingMode: "user",
          });
          await room.localParticipant.publishTrack(localVideoTrack);
          attachLocalVideoTrack(localVideoTrack);
          isCameraEnabled = true;
          updateCameraButton();
        } catch (retryError) {
          console.error("Error creating video track (retry):", retryError);
        }
      }
    }
  } catch (error) {
    console.error("Error publishing tracks:", error);
  }
}

// Загрузка списка доступных устройств
async function loadAvailableDevices() {
  try {
    // Запрашиваем разрешение на доступ к устройствам
    await navigator.mediaDevices.getUserMedia({ audio: true, video: true });

    // Получаем список устройств
    const devices = await navigator.mediaDevices.enumerateDevices();

    availableDevices.videoInputs = devices.filter(device => device.kind === 'videoinput');
    availableDevices.audioInputs = devices.filter(device => device.kind === 'audioinput');
    availableDevices.audioOutputs = devices.filter(device => device.kind === 'audiooutput');

    console.log("Доступные устройства:", {
      камеры: availableDevices.videoInputs.length,
      микрофоны: availableDevices.audioInputs.length,
      динамики: availableDevices.audioOutputs.length
    });

    // Загружаем сохраненные настройки
    selectedCameraId = localStorage.getItem("selectedCameraId") || null;
    selectedMicrophoneId = localStorage.getItem("selectedMicrophoneId") || null;
    selectedSpeakerId = localStorage.getItem("selectedSpeakerId") || null;

    // Обновляем селекты в модальном окне
    updateDeviceSelects();

    return availableDevices;
  } catch (error) {
    console.error("Ошибка загрузки устройств:", error);
    return null;
  }
}

// Обновление селектов в модальном окне
function updateDeviceSelects() {
  // Очищаем селекты
  cameraSelect.innerHTML = '<option value="">Выберите камеру...</option>';
  microphoneSelect.innerHTML = '<option value="">Выберите микрофон...</option>';
  speakerSelect.innerHTML = '<option value="">Выберите динамики...</option>';

  // Заполняем камеры
  availableDevices.videoInputs.forEach((device, index) => {
    const option = document.createElement('option');
    option.value = device.deviceId;
    option.textContent = device.label || `Камера ${index + 1}`;
    if (device.deviceId === selectedCameraId) {
      option.selected = true;
    }
    cameraSelect.appendChild(option);
  });

  // Заполняем микрофоны
  availableDevices.audioInputs.forEach((device, index) => {
    const option = document.createElement('option');
    option.value = device.deviceId;
    option.textContent = device.label || `Микрофон ${index + 1}`;
    if (device.deviceId === selectedMicrophoneId) {
      option.selected = true;
    }
    microphoneSelect.appendChild(option);
  });

  // Заполняем динамики
  availableDevices.audioOutputs.forEach((device, index) => {
    const option = document.createElement('option');
    option.value = device.deviceId;
    option.textContent = device.label || `Динамики ${index + 1}`;
    if (device.deviceId === selectedSpeakerId) {
      option.selected = true;
    }
    speakerSelect.appendChild(option);
  });
}

// Показать модальное окно выбора устройств
async function showDeviceSettingsModal() {
  // Загружаем устройства если еще не загружены
  if (availableDevices.videoInputs.length === 0) {
    await loadAvailableDevices();
  } else {
    updateDeviceSelects();
  }

  deviceSettingsModal.classList.remove("hidden");
}

// Скрыть модальное окно выбора устройств
function hideDeviceSettingsModal() {
  deviceSettingsModal.classList.add("hidden");
}

// Применить выбранные устройства
async function applyDeviceSettings() {
  const newCameraId = cameraSelect.value || null;
  const newMicrophoneId = microphoneSelect.value || null;
  const newSpeakerId = speakerSelect.value || null;

  // Сохраняем выбор
  selectedCameraId = newCameraId;
  selectedMicrophoneId = newMicrophoneId;
  selectedSpeakerId = newSpeakerId;

  localStorage.setItem("selectedCameraId", selectedCameraId || "");
  localStorage.setItem("selectedMicrophoneId", selectedMicrophoneId || "");
  localStorage.setItem("selectedSpeakerId", selectedSpeakerId || "");

  console.log("Применены настройки устройств:", {
    камера: selectedCameraId,
    микрофон: selectedMicrophoneId,
    динамики: selectedSpeakerId
  });

  // Если треки уже созданы, пересоздаем их с новыми устройствами
  if (room) {
    const wasMicEnabled = isMicEnabled;
    const wasCameraEnabled = isCameraEnabled;

    // Останавливаем текущие треки
    if (localAudioTrack) {
      await room.localParticipant.unpublishTrack(localAudioTrack);
      localAudioTrack.stop();
      localAudioTrack = null;
      isMicEnabled = false;
    }

    if (localVideoTrack) {
      await room.localParticipant.unpublishTrack(localVideoTrack);
      localVideoTrack.stop();
      localVideoTrack = null;
      detachLocalVideoTrack();
      isCameraEnabled = false;
    }

    // Создаем новые треки с выбранными устройствами
    await publishLocalTracks(wasMicEnabled, wasCameraEnabled);

    // Применяем выбранные динамики к существующим аудио элементам
    if (selectedSpeakerId) {
      const audioElements = document.querySelectorAll('audio[data-participant]');
      for (const audioElement of audioElements) {
        if (audioElement.setSinkId) {
          try {
            await audioElement.setSinkId(selectedSpeakerId);
            console.log("Применены динамики к существующему аудио элементу");
          } catch (sinkError) {
            console.warn("Не удалось применить динамики:", sinkError);
          }
        }
      }
    }
  }

  hideDeviceSettingsModal();
}

function attachLocalVideoTrack(track) {
  if (track && localVideoElement) {
    track.attach(localVideoElement);
  }
  if (track && localVideoChatElement) {
    track.attach(localVideoChatElement);
  }
  if (track && localVideoScreenElement) {
    track.attach(localVideoScreenElement);
  }
}

function detachLocalVideoTrack() {
  if (localVideoElement) {
    localVideoElement.srcObject = null;
  }
  if (localVideoChatElement) {
    localVideoChatElement.srcObject = null;
  }
  if (localVideoScreenElement) {
    localVideoScreenElement.srcObject = null;
  }
}

function attachVideoTrack(track, elementId) {
  const element = document.getElementById(elementId);
  if (element) {
    track.attach(element);
    console.log(`Attached track ${track.kind} to ${elementId}`);
    return true;
  }
  console.warn(`Element ${elementId} not found for attaching track`);
  return false;
}

async function handleTrackSubscribed(track, publication, participant) {
  console.log("Track subscribed:", track.kind, "from", participant.identity);

  // Игнорируем локальные треки
  if (participant.isLocal) {
    return;
  }

  // Получаем или создаем запись для участника
  let participantData = remoteParticipants.get(participant.identity);
  if (!participantData) {
    participantData = {
      videoTrack: null,
      audioTrack: null,
      element: null,
    };
    remoteParticipants.set(participant.identity, participantData);
  }

  if (track.kind === "video") {
    participantData.videoTrack = track;

    // Проверяем, является ли трек демонстрацией экрана
    if (track.source === "screen_share" || track.source === "screen") {
      console.log("Detected screen share track from", participant.identity);
      const screenElement = document.getElementById("screen-share-video");
      if (screenElement) {
        track.attach(screenElement);
        setRoomView("screen");
        console.log("Attached screen share track to screen-share-video and switched to screen view");
      }
    } else {
      // Определяем элемент для отображения в зависимости от текущего вида
      const elementId = getRemoteVideoElementId();
      const element = document.getElementById(elementId);

      if (element) {
        participantData.element = element;
        track.attach(element);
        console.log("Attached video track to", elementId);
      }
    }
  } else if (track.kind === "audio") {
    participantData.audioTrack = track;

    // Создаем аудио элемент для воспроизведения
    const audioElement = document.createElement("audio");
    audioElement.autoplay = true;
    audioElement.playsInline = true;
    audioElement.setAttribute("data-participant", participant.identity);

    // Применяем выбранные динамики если указаны
    if (selectedSpeakerId && audioElement.setSinkId) {
      try {
        await audioElement.setSinkId(selectedSpeakerId);
        console.log("Применены динамики для участника:", participant.identity);
      } catch (sinkError) {
        console.warn("Не удалось применить динамики:", sinkError);
      }
    }

    track.attach(audioElement);
    document.body.appendChild(audioElement);
    console.log("Attached audio track for", participant.identity);
  }

  // Обновляем layout после подписки на трек
  updateRoomLayout();
}

function handleTrackUnsubscribed(track, publication, participant) {
  console.log("Track unsubscribed:", track.kind, "from", participant.identity);

  if (participant.isLocal) {
    return;
  }

  const participantData = remoteParticipants.get(participant.identity);
  if (participantData) {
    if (track.kind === "video") {
      if (participantData.element) {
        track.detach(participantData.element);
        participantData.element.srcObject = null;
      }
      participantData.videoTrack = null;
    } else if (track.kind === "audio") {
      const audioElement = document.querySelector(`audio[data-participant="${participant.identity}"]`);
      if (audioElement) {
        track.detach(audioElement);
        audioElement.remove();
      }
      participantData.audioTrack = null;
    }

    // Если отписались от трека демонстрации экрана, возвращаемся в обычный вид
    if (track.source === "screen_share" || track.source === "screen") {
      console.log("Screen share track unsubscribed, returning to default view");
      setRoomView("default");
    }

    // Если у участника больше нет треков, удаляем его из списка
    if (!participantData.videoTrack && !participantData.audioTrack) {
      remoteParticipants.delete(participant.identity);
    }

    // Обновляем layout после отписки от трека
    updateRoomLayout();
  }
}

function handleTrackMuted(publication, participant) {
  console.log("Track muted:", publication.kind, "from", participant.identity);
}

function handleTrackUnmuted(publication, participant) {
  console.log("Track unmuted:", publication.kind, "from", participant.identity);
}

function handleLocalTrackPublished(publication, participant) {
  console.log("Local track published:", publication.kind);
}

function handleLocalTrackUnpublished(publication, participant) {
  console.log("Local track unpublished:", publication.kind);
}

function handleDataReceived(payload, participant) {
  try {
    const data = JSON.parse(new TextDecoder().decode(payload));
    if (data.type === "chat") {
      appendChatMessage({
        author: participant.name || "Участник",
        text: data.message,
        me: false,
      });
    }
  } catch (error) {
    console.error("Error parsing data:", error);
  }
}

function handleParticipantConnected(participant) {
  console.log("Participant connected:", participant.identity, participant.name);
  appendChatMessage({
    author: "Система",
    text: `${participant.name || participant.identity} присоединился`,
    me: false,
  });

  // Обновляем layout при подключении участника
  updateRoomLayout();
}

function handleParticipantDisconnected(participant) {
  console.log("Participant disconnected:", participant.identity);

  // Очищаем треки участника
  const participantData = remoteParticipants.get(participant.identity);
  if (participantData) {
    if (participantData.videoTrack && participantData.element) {
      participantData.videoTrack.detach(participantData.element);
      participantData.element.srcObject = null;
    }
    const audioElement = document.querySelector(`audio[data-participant="${participant.identity}"]`);
    if (audioElement) {
      audioElement.remove();
    }
    remoteParticipants.delete(participant.identity);
  }

  appendChatMessage({
    author: "Система",
    text: `${participant.name || participant.identity} покинул комнату`,
    me: false,
  });

  // Обновляем layout при отключении участника
  updateRoomLayout();
}

function getRemoteVideoElementId() {
  switch (currentRoomView) {
    case "chat":
      return "remote-video-chat";
    case "screen":
      return "remote-video-screen";
    default:
      return "remote-video";
  }
}

function setRoomView(mode) {
  currentRoomView = mode;
  viewDefault.classList.toggle("hidden", mode !== "default");
  viewChat.classList.toggle("hidden", mode !== "chat");
  viewScreen.classList.toggle("hidden", mode !== "screen");

  btnRoomChat.classList.toggle("small-rect--active", mode === "chat");
  btnRoomScreen.classList.toggle("circle-btn--screen-share-on", mode === "screen");

  // Переподключаем удаленные видео треки к новым элементам
  remoteParticipants.forEach((participantData, identity) => {
    if (participantData.videoTrack) {
      const newElementId = getRemoteVideoElementId();
      const newElement = document.getElementById(newElementId);
      if (newElement && participantData.element !== newElement) {
        participantData.videoTrack.detach(participantData.element);
        participantData.videoTrack.attach(newElement);
        participantData.element = newElement;
      }
    }
  });

  // Обновляем layout после смены вида
  updateRoomLayout();
}

// Функция для обновления layout в зависимости от количества участников
function updateRoomLayout() {
  if (!room || currentRoomView !== "default") {
    return; // Обновляем только для default view
  }

  // Подсчитываем участников с видео треками (более точный подсчет)
  let remoteParticipantsWithVideo = 0;
  remoteParticipants.forEach((participantData) => {
    if (participantData.videoTrack) {
      remoteParticipantsWithVideo++;
    }
  });

  const roomRow = document.querySelector(".room-row");
  const localParticipant = document.querySelector(".room-participant--me");
  const remoteParticipant = document.querySelector(".room-participant:not(.room-participant--me)");

  if (!roomRow || !localParticipant) {
    return;
  }

  if (remoteParticipantsWithVideo === 0) {
    // Один участник - на весь экран
    roomRow.classList.add("room-row--single");
    localParticipant.classList.add("room-participant--fullscreen");
    if (remoteParticipant) {
      remoteParticipant.classList.add("hidden");
    }
    console.log("Layout: один участник - полноэкранный режим");
  } else {
    // Два и более участников - разделение экрана
    roomRow.classList.remove("room-row--single");
    localParticipant.classList.remove("room-participant--fullscreen");
    if (remoteParticipant) {
      remoteParticipant.classList.remove("hidden");
    }
    console.log(`Layout: ${remoteParticipantsWithVideo + 1} участников - разделение экрана`);
  }
}

// Управление микрофоном
btnRoomMic.addEventListener("click", async () => {
  if (!room) return;

  try {
    const { createLocalAudioTrack } = window.LiveKitClient || {};
    if (!createLocalAudioTrack) {
      console.error("LiveKit functions not available");
      return;
    }

    if (isMicEnabled) {
      if (localAudioTrack) {
        await room.localParticipant.unpublishTrack(localAudioTrack);
        localAudioTrack.stop();
        localAudioTrack = null;
      }
      isMicEnabled = false;
    } else {
      const audioOptions = {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      };

      // Используем выбранный микрофон если указан
      if (selectedMicrophoneId) {
        audioOptions.deviceId = { exact: selectedMicrophoneId };
      }

      try {
        localAudioTrack = await createLocalAudioTrack(audioOptions);
        await room.localParticipant.publishTrack(localAudioTrack);
        isMicEnabled = true;
      } catch (deviceError) {
        // Если не удалось с выбранным устройством, пробуем без него
        console.warn("Ошибка с выбранным микрофоном, пробуем без указания устройства:", deviceError);
        localAudioTrack = await createLocalAudioTrack({
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        });
        await room.localParticipant.publishTrack(localAudioTrack);
        isMicEnabled = true;
      }
    }
    updateMicButton();
  } catch (error) {
    console.error("Error toggling mic:", error);
    alert("Не удалось включить микрофон. Проверьте разрешения браузера.");
  }
});

function updateMicButton() {
  btnRoomMic.classList.toggle("active", isMicEnabled);
}

// Управление камерой
btnRoomCamera.addEventListener("click", async () => {
  if (!room) return;

  try {
    const { createLocalVideoTrack } = window.LiveKitClient || {};
    if (!createLocalVideoTrack) {
      console.error("LiveKit functions not available");
      return;
    }

    if (isCameraEnabled) {
      if (localVideoTrack) {
        await room.localParticipant.unpublishTrack(localVideoTrack);
        localVideoTrack.stop();
        localVideoTrack = null;
        detachLocalVideoTrack();
      }
      isCameraEnabled = false;
    } else {
      const videoOptions = {
        resolution: { width: 1280, height: 720 },
      };

      // Используем выбранную камеру если указана
      if (selectedCameraId) {
        videoOptions.deviceId = { exact: selectedCameraId };
      } else {
        videoOptions.facingMode = "user";
      }

      try {
        localVideoTrack = await createLocalVideoTrack(videoOptions);
        await room.localParticipant.publishTrack(localVideoTrack);
        attachLocalVideoTrack(localVideoTrack);
        isCameraEnabled = true;
      } catch (deviceError) {
        // Если не удалось с выбранной камерой, пробуем без нее
        console.warn("Ошибка с выбранной камерой, пробуем без указания устройства:", deviceError);
        localVideoTrack = await createLocalVideoTrack({
          resolution: { width: 1280, height: 720 },
          facingMode: "user",
        });
        await room.localParticipant.publishTrack(localVideoTrack);
        attachLocalVideoTrack(localVideoTrack);
        isCameraEnabled = true;
      }
    }
    updateCameraButton();
  } catch (error) {
    console.error("Error toggling camera:", error);
    alert("Не удалось включить камеру. Проверьте разрешения браузера.");
  }
});

function updateCameraButton() {
  btnRoomCamera.classList.toggle("active", isCameraEnabled);
}

// Демонстрация экрана (server-side screen sharing)
btnRoomScreen.addEventListener("click", async () => {
  if (isScreenSharing) {
    // Остановка демонстрации экрана
    await stopServerScreenShare();
    isScreenSharing = false;
    setRoomView("default");
  } else {
    // Начало демонстрации экрана через сервер
    try {
      await startServerScreenShare();
      isScreenSharing = true;
      setRoomView("screen");
    } catch (error) {
      console.error("Error starting server screen share:", error);
      const errorMessage = error.message || error.toString();
      // Only try LiveKit fallback if server-side failed due to connection issues
      // Don't fallback if it's a clear error like "room not found" or auth issues
      if (errorMessage.includes("room not found") || errorMessage.includes("authentication") || errorMessage.includes("unauthorized")) {
        alert("Ошибка: " + errorMessage);
        return;
      }
      // Fallback to LiveKit screen sharing if server-side fails
      try {
        await startLiveKitScreenShare();
        isScreenSharing = true;
        setRoomView("screen");
      } catch (fallbackError) {
        console.error("Error with LiveKit screen share fallback:", fallbackError);
        alert("Не удалось начать демонстрацию экрана: " + (fallbackError.message || fallbackError.toString()));
      }
    }
  }
});

// Server-side screen sharing functions
async function startServerScreenShare() {
  if (serverScreenSharePC) {
    console.warn("Server screen share already active");
    return;
  }

  // Create WebRTC peer connection
  serverScreenSharePC = new RTCPeerConnection({
    iceServers: [{ urls: "stun:stun.l.google.com:19302" }],
  });

  // Handle connection state changes
  serverScreenSharePC.onconnectionstatechange = () => {
    const state = serverScreenSharePC.connectionState;
    console.log("Peer connection state:", state);
    if (state === "failed" || state === "disconnected") {
      console.error("Peer connection failed or disconnected:", state);
      // Clean up on failure
      if (serverScreenSharePC) {
        serverScreenSharePC.close();
        serverScreenSharePC = null;
      }
    }
  };

  // Handle errors
  serverScreenSharePC.onerror = (error) => {
    console.error("Peer connection error:", error);
  };

  // Handle incoming video stream from server
  serverScreenSharePC.ontrack = (event) => {
    console.log("Received track from server", event.track.kind);
    if (event.track.kind === "video") {
      const videoElement = document.getElementById("screen-share-video");
      if (videoElement) {
        videoElement.srcObject = new MediaStream([event.track]);
        videoElement.play().catch((err) => {
          console.error("Error playing video:", err);
        });
      }
    }
  };

  // Handle ICE candidates
  serverScreenSharePC.onicecandidate = async (event) => {
    if (event.candidate && serverScreenSharePeerId) {
      try {
        await fetch(`/screen-share/ice/${serverScreenSharePeerId}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(event.candidate.toJSON()),
        });
      } catch (error) {
        console.error("Error sending ICE candidate:", error);
      }
    }
  };

  // Create offer
  const offer = await serverScreenSharePC.createOffer();
  await serverScreenSharePC.setLocalDescription(offer);

  // Send offer to server
  const response = await fetch("/screen-share/offer", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      sdp: offer.sdp,
      type: offer.type,
    }),
  });

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    const errorMessage = errorData.error || "Failed to establish connection with server";
    throw new Error(errorMessage);
  }

  const answerData = await response.json();
  serverScreenSharePeerId = response.headers.get("X-Peer-Connection-ID");

  // Set remote description (answer)
  try {
    await serverScreenSharePC.setRemoteDescription(
      new RTCSessionDescription({
        type: answerData.type,
        sdp: answerData.sdp,
      })
    );
  } catch (error) {
    console.error("Error setting remote description:", error);
    if (serverScreenSharePC) {
      serverScreenSharePC.close();
      serverScreenSharePC = null;
    }
    throw new Error("Could not establish connection: " + (error.message || error.toString()));
  }

  // Poll for server ICE candidates
  if (serverScreenSharePeerId) {
    pollServerICECandidates(serverScreenSharePeerId);
  }
}

async function pollServerICECandidates(peerId) {
  const maxAttempts = 50;
  let attempts = 0;

  const poll = async () => {
    if (attempts >= maxAttempts || !serverScreenSharePC) {
      return;
    }

    try {
      const response = await fetch(`/screen-share/ice/${peerId}`);
      if (response.ok) {
        const data = await response.json();
        if (data.candidates && data.candidates.length > 0) {
          for (const candidate of data.candidates) {
            await serverScreenSharePC.addICECandidate(candidate);
          }
        }
      }
    } catch (error) {
      console.error("Error polling ICE candidates:", error);
    }

    attempts++;
    setTimeout(poll, 500);
  };

  poll();
}

async function stopServerScreenShare() {
  if (serverScreenSharePeerId) {
    try {
      await fetch(`/screen-share/hangup/${serverScreenSharePeerId}`, {
        method: "POST",
      });
    } catch (error) {
      console.error("Error hanging up:", error);
    }
    serverScreenSharePeerId = null;
  }

  if (serverScreenSharePC) {
    serverScreenSharePC.close();
    serverScreenSharePC = null;
  }

  const videoElement = document.getElementById("screen-share-video");
  if (videoElement) {
    videoElement.srcObject = null;
  }
}

// LiveKit screen sharing (fallback)
async function startLiveKitScreenShare() {
  if (!room) {
    throw new Error("Room not initialized");
  }

  const { createLocalScreenTracks } = window.LiveKitClient || {};
  if (!createLocalScreenTracks) {
    throw new Error("LiveKit functions not available");
  }

  screenTrack = await createLocalScreenTracks({
    resolution: { width: 1920, height: 1080 },
  });
  if (screenTrack && screenTrack.length > 0) {
    const track = screenTrack[0];
    await room.localParticipant.publishTrack(track);
    attachVideoTrack(track, "screen-share-video");
  }
}

// Чат
btnRoomChat.addEventListener("click", () => {
  if (currentRoomView === "chat") {
    setRoomView("default");
  } else {
    setRoomView("chat");
  }
});

chatSend.addEventListener("click", () => {
  sendChatMessage();
});

chatInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    sendChatMessage();
  }
});

async function sendChatMessage() {
  const text = chatInput.value.trim();
  if (!text || !currentRoomId) return;

  const token = getAccessToken();
  if (!token) return;

  // Отправка через API
  try {
    const response = await fetch(`${API_BASE}/rooms/${currentRoomId}/chat/messages`, {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ content: text }),
    });

    if (response.ok) {
      appendChatMessage({ author: "Я", text, me: true });
      chatInput.value = "";
    }
  } catch (error) {
    console.error("Error sending chat message:", error);
  }

  // Также отправляем через LiveKit data channel для реального времени
  if (room) {
    try {
      const { DataPacket_Kind } = window.LiveKitClient || {};
      const data = JSON.stringify({ type: "chat", message: text });
      room.localParticipant.publishData(
        new TextEncoder().encode(data),
        DataPacket_Kind?.RELIABLE || 0
      );
    } catch (error) {
      console.error("Error sending via LiveKit:", error);
    }
  }
}

function appendChatMessage({ author, text, me }) {
  const div = document.createElement("div");
  div.className = `chat-message ${me ? "chat-message--me" : "chat-message--guest"}`;
  div.innerHTML = `<div class="chat-author">${author}</div><div>${text}</div>`;
  chatMessages.appendChild(div);
  chatMessages.scrollTop = chatMessages.scrollHeight;
}

// Показать отдельное окно с ID комнаты
function showRoomIdModal(roomId) {
  const backdrop = document.createElement("div");
  backdrop.className = "modal-backdrop";
  backdrop.innerHTML = `
    <div class="modal">
      <div class="modal-title">ID вашей комнаты</div>
      <div class="modal-sub">Поделитесь этим ID, чтобы участники могли подключиться</div>
      <input class="modal-input" value="${roomId}" readonly />
      <div class="modal-actions">
        <button class="modal-btn modal-btn--primary" id="room-id-ok">Понятно</button>
      </div>
    </div>
  `;
  document.body.appendChild(backdrop);

  document.getElementById("room-id-ok").addEventListener("click", () => {
    backdrop.remove();
  });
}

// Завершение звонка
btnRoomLeave.addEventListener("click", async () => {
  if (room) {
    try {
      if (localVideoTrack) {
        localVideoTrack.stop();
      }
      if (localAudioTrack) {
        localAudioTrack.stop();
      }
      if (screenTrack) {
        if (Array.isArray(screenTrack)) {
          screenTrack.forEach((t) => t.stop());
        } else {
          screenTrack.stop();
        }
      }
      await stopServerScreenShare();
      await room.disconnect();
    } catch (error) {
      console.error("Error disconnecting:", error);
    }
    room = null;
  }

  // Уведомление сервера о выходе
  if (currentRoomId) {
    const token = getAccessToken();
    if (token) {
      try {
        await fetch(`${API_BASE}/rooms/${currentRoomId}/leave`, {
          method: "POST",
          headers: {
            "Authorization": `Bearer ${token}`,
          },
        });
      } catch (error) {
        console.error("Error leaving room:", error);
      }
    }
  }

  window.location.href = "MainMenu.html";
});

// Функция ожидания загрузки LiveKit SDK
function waitForLiveKit(maxAttempts = 100, interval = 100) {
  return new Promise(async (resolve, reject) => {
    // Сначала убеждаемся, что скрипт загружается
    if (window.loadLiveKitScript && typeof window.loadLiveKitScript === 'function') {
      try {
        await window.loadLiveKitScript();
      } catch (err) {
        console.warn("Ошибка при загрузке LiveKit через loadLiveKitScript:", err);
      }
    }

    let attempts = 0;
    const checkLiveKit = () => {
      attempts++;
      const LiveKit = getLiveKitSDK();

      if (LiveKit && LiveKit.Room) {
        console.log("LiveKit SDK найден:", LiveKit);
        console.log("Доступные методы:", Object.keys(LiveKit).slice(0, 20));
        resolve(LiveKit);
        return;
      }

      if (attempts >= maxAttempts) {
        // Детальная диагностика
        console.error("=== ДЕТАЛЬНАЯ ДИАГНОСТИКА LiveKit SDK ===");
        console.error("Попыток проверки:", attempts);

        const allGlobals = Object.keys(window).filter(k =>
          k.toLowerCase().includes('livekit') ||
          k.toLowerCase().includes('room') ||
          k.toLowerCase().includes('track')
        );
        console.error("Глобальные переменные с 'livekit', 'room', 'track':", allGlobals);

        // Показываем содержимое найденных переменных
        allGlobals.forEach(key => {
          try {
            const obj = window[key];
            console.error(`window.${key}:`, obj);
            if (obj && typeof obj === 'object') {
              console.error(`  - Тип:`, typeof obj);
              console.error(`  - Ключи (первые 20):`, Object.keys(obj).slice(0, 20));
              if (obj.Room) {
                console.error(`  - Room найден!`);
              }
              if (obj.default) {
                console.error(`  - default найден:`, obj.default);
                if (obj.default.Room) {
                  console.error(`  - default.Room найден!`);
                }
              }
            }
          } catch (e) {
            console.error(`  - Ошибка при проверке ${key}:`, e);
          }
        });

        // Проверяем загруженные скрипты
        const scripts = Array.from(document.querySelectorAll('script'));
        console.error("Все скрипты на странице:", scripts.map(s => ({
          src: s.src,
          id: s.id,
          async: s.async,
          defer: s.defer
        })));

        reject(new Error("LiveKit SDK не загрузился за отведенное время. Проверьте консоль браузера для деталей."));
        return;
      }

      setTimeout(checkLiveKit, interval);
    };

    // Начинаем проверку сразу
    checkLiveKit();
  });
}

// Обработчики для модального окна выбора устройств
if (btnRoomSettings) {
  btnRoomSettings.addEventListener("click", () => {
    showDeviceSettingsModal();
  });
}

if (deviceSettingsCancel) {
  deviceSettingsCancel.addEventListener("click", () => {
    hideDeviceSettingsModal();
  });
}

if (deviceSettingsApply) {
  deviceSettingsApply.addEventListener("click", () => {
    applyDeviceSettings();
  });
}

// Закрытие модального окна по клику вне его
if (deviceSettingsModal) {
  deviceSettingsModal.addEventListener("click", (e) => {
    if (e.target === deviceSettingsModal) {
      hideDeviceSettingsModal();
    }
  });
}

// Копирование ID комнаты
if (copyRoomIdBtn) {
  copyRoomIdBtn.addEventListener("click", async () => {
    if (!currentRoomId) {
      alert("ID комнаты еще не загружен");
      return;
    }

    try {
      await navigator.clipboard.writeText(currentRoomId);
      
      // Визуальная обратная связь
      copyRoomIdBtn.classList.add("copied");
      const originalTitle = copyRoomIdBtn.getAttribute("title");
      copyRoomIdBtn.setAttribute("title", "Скопировано!");
      
      setTimeout(() => {
        copyRoomIdBtn.classList.remove("copied");
        copyRoomIdBtn.setAttribute("title", originalTitle || "Копировать ID комнаты");
      }, 2000);
    } catch (error) {
      console.error("Ошибка копирования:", error);
      // Fallback для старых браузеров
      const textArea = document.createElement("textarea");
      textArea.value = currentRoomId;
      textArea.style.position = "fixed";
      textArea.style.opacity = "0";
      document.body.appendChild(textArea);
      textArea.select();
      try {
        document.execCommand("copy");
        copyRoomIdBtn.classList.add("copied");
        const originalTitle = copyRoomIdBtn.getAttribute("title");
        copyRoomIdBtn.setAttribute("title", "Скопировано!");
        setTimeout(() => {
          copyRoomIdBtn.classList.remove("copied");
          copyRoomIdBtn.setAttribute("title", originalTitle || "Копировать ID комнаты");
        }, 2000);
      } catch (fallbackError) {
        console.error("Ошибка fallback копирования:", fallbackError);
        alert("Не удалось скопировать ID комнаты. ID: " + currentRoomId);
      }
      document.body.removeChild(textArea);
    }
  });
}

// Инициализация при загрузке страницы
document.addEventListener("DOMContentLoaded", async () => {
  console.log("DOM загружен, начинаем инициализацию LiveKit...");

  try {
    // Ждем загрузки LiveKit SDK (максимум 10 секунд, проверяем каждые 100мс)
    console.log("Ожидание загрузки LiveKit SDK...");
    const LiveKit = await waitForLiveKit(100, 100);

    // Извлекаем нужные функции из SDK
    const Room = LiveKit.Room || (LiveKit.default && LiveKit.default.Room);
    const createLocalAudioTrack = LiveKit.createLocalAudioTrack || (LiveKit.default && LiveKit.default.createLocalAudioTrack);
    const createLocalVideoTrack = LiveKit.createLocalVideoTrack || (LiveKit.default && LiveKit.default.createLocalVideoTrack);
    const createLocalScreenTracks = LiveKit.createLocalScreenTracks || (LiveKit.default && LiveKit.default.createLocalScreenTracks);
    const DataPacket_Kind = LiveKit.DataPacket_Kind || (LiveKit.default && LiveKit.default.DataPacket_Kind);

    // Сохраняем в window для использования в других местах
    window.LiveKitClient = {
      Room,
      createLocalAudioTrack,
      createLocalVideoTrack,
      createLocalScreenTracks,
      DataPacket_Kind
    };

    console.log("LiveKit SDK готов к использованию");
    console.log("Доступные функции:", Object.keys(window.LiveKitClient));

    // Небольшая задержка для гарантии полной инициализации
    setTimeout(() => {
      console.log("Запуск initRoom...");
      initRoom();
    }, 300);
  } catch (error) {
    console.error("Критическая ошибка загрузки LiveKit SDK:", error);
    console.error("Стек ошибки:", error.stack);

    if (roomBanner) {
      roomBanner.textContent = "Ошибка: LiveKit SDK не загружен";
    }
    if (roomSubtitle) {
      roomSubtitle.textContent = error.message || "Проверьте консоль браузера";
    }

    // Показываем более информативное сообщение
    const errorMsg = `Не удалось загрузить LiveKit SDK.\n\n` +
      `Возможные причины:\n` +
      `1. Проблемы с интернет-соединением\n` +
      `2. Блокировка CDN файрволом или расширениями браузера\n` +
      `3. Проблемы с CDN серверами\n\n` +
      `Попробуйте:\n` +
      `- Обновить страницу (F5)\n` +
      `- Проверить консоль браузера (F12)\n` +
      `- Отключить блокировщики рекламы\n` +
      `- Проверить подключение к интернету`;

    alert(errorMsg);
  }
});
