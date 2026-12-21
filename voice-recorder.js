

const DB_NAME = 'vkorn-voice-db';
const STORE_NAME = 'recordings';
const LIBRARY_KEY = 'vkorn-custom-library';

let db = null;
let recorder = null;
let recognition = null;
let stream = null;
let chunks = [];
let finalTranscript = '';
let pendingVoiceId = null;
let playbackUrl = null;
let recognitionFailed = false;
let recognitionActive = false;

const adminSection = document.querySelector('.admin-section');
const addThoughtBtn = document.getElementById('addThoughtBtn');
const thoughtInput = document.getElementById('adminThought');
const categoryInput = document.getElementById('adminCategory');

if (!adminSection || !addThoughtBtn || !thoughtInput || !categoryInput) {
  console.error('V.KORN: не найдены элементы библиотеки.');
} else {
  const panel = document.createElement('div');
  panel.id = 'voiceRecorderPanel';
  panel.style.cssText = `
    margin: 20px 0;
    padding: 18px;
    border: 1px solid #b89545;
    border-radius: 14px;
    text-align: center;
  `;

  panel.innerHTML = `
    <div class="section-kicker">ГОЛОСОВАЯ МЫСЛЬ</div>
    <p class="note">
      Запишите мысль голосом. Приложение попробует
      преобразовать речь в текст.
    </p>

    <button type="button" id="voiceRecordBtn" class="primary" disabled>
      🎙 Записать голос
    </button>

    <p id="voiceStatus" class="note">
      Подготавливаем диктофон...
    </p>

    <audio
      id="voicePlayback"
      controls
      hidden
      style="width:100%;margin:12px 0"
    ></audio>

    <button
      type="button"
      id="voiceDeleteBtn"
      class="secondary"
      hidden
    >
      Удалить запись
    </button>
  `;

  addThoughtBtn.before(panel);

  const recordBtn = panel.querySelector('#voiceRecordBtn');
  const status = panel.querySelector('#voiceStatus');
  const audio = panel.querySelector('#voicePlayback');
  const deleteBtn = panel.querySelector('#voiceDeleteBtn');

  const SpeechAPI =
    window.SpeechRecognition ||
    window.webkitSpeechRecognition;

  function openDatabase() {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, 1);

      request.onupgradeneeded = () => {
        const database = request.result;

        if (!database.objectStoreNames.contains(STORE_NAME)) {
          database.createObjectStore(STORE_NAME, {
            keyPath: 'id'
          });
        }
      };

      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  function saveRecording(record) {
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(STORE_NAME, 'readwrite');
      transaction.objectStore(STORE_NAME).put(record);

      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
    });
  }

  function getRecording(id) {
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(STORE_NAME, 'readonly');
      const request = transaction.objectStore(STORE_NAME).get(id);

      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  function deleteRecording(id) {
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(STORE_NAME, 'readwrite');
      transaction.objectStore(STORE_NAME).delete(id);

      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
    });
  }

  function getLatestRecording() {
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(STORE_NAME, 'readonly');
      const request = transaction.objectStore(STORE_NAME).getAll();

      request.onsuccess = () => {
        const records = request.result || [];
        records.sort((a, b) => b.createdAt - a.createdAt);
        resolve(records[0] || null);
      };

      request.onerror = () => reject(request.error);
    });
  }

  async function showRecording(record) {
    if (playbackUrl) {
      URL.revokeObjectURL(playbackUrl);
      playbackUrl = null;
    }

    if (!record) {
      audio.hidden = true;
      audio.removeAttribute('src');
      deleteBtn.hidden = true;
      pendingVoiceId = null;
      return;
    }

    pendingVoiceId = record.id;
    playbackUrl = URL.createObjectURL(record.blob);
    audio.src = playbackUrl;
    audio.hidden = false;
    deleteBtn.hidden = false;
  }

  function updateThoughtText(interimText = '') {
    const completeText = (
      finalTranscript + interimText
    ).trim();

    thoughtInput.value = completeText;
    thoughtInput.dispatchEvent(
      new Event('input', { bubbles: true })
    );
    thoughtInput.dispatchEvent(
      new Event('change', { bubbles: true })
    );
  }

  function stopSpeechRecognition() {
    recognitionActive = false;

    if (recognition) {
      try {
        recognition.stop();
      } catch (error) {
        console.log('Распознавание уже остановлено.');
      }
    }
  }

  function startSpeechRecognition() {
    if (!SpeechAPI) {
      status.textContent =
        'Запись работает, но браузер не поддерживает распознавание речи.';
      return;
    }

    finalTranscript = '';
    recognitionFailed = false;

    recognition = new SpeechAPI();

    recognition.lang = 'ru-RU';
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;

    recognition.onstart = () => {
      recognitionActive = true;
      status.textContent =
        'Говорите. Распознаём русскую речь...';
    };

    recognition.onresult = event => {
      let interimText = '';

      for (
        let i = event.resultIndex;
        i < event.results.length;
        i++
      ) {
        const result = event.results[i];
        const words = result[0].transcript;

        if (result.isFinal) {
          finalTranscript += words + ' ';
        } else {
          interimText += words;
        }
      }

      updateThoughtText(interimText);

      if (thoughtInput.value.trim()) {
        status.textContent = 'Текст распознан.';
      }
    };

    recognition.onerror = event => {
      console.error(
        'Ошибка распознавания речи:',
        event.error
      );

      const errors = {
        'not-allowed':
          'Разрешите распознавание речи в браузере.',
        'service-not-allowed':
          'Сервис распознавания речи недоступен.',
        'network':
          'Ошибка сети при распознавании речи.',
        'no-speech':
          'Речь не обнаружена. Продолжайте говорить.',
        'audio-capture':
          'Не удалось получить звук с микрофона.',
        'language-not-supported':
          'Русский язык не поддерживается сервисом.',
        'aborted':
          'Распознавание остановлено.'
      };

      if (
        event.error !== 'no-speech' &&
        event.error !== 'aborted'
      ) {
        recognitionFailed = true;
        status.textContent =
          errors[event.error] ||
          'Ошибка распознавания: ' + event.error;
      }
    };

    recognition.onend = () => {
      recognitionActive = false;

      if (
        recorder &&
        recorder.state === 'recording' &&
        !recognitionFailed
      ) {
        setTimeout(() => {
          if (
            recorder &&
            recorder.state === 'recording' &&
            !recognitionActive &&
            !recognitionFailed
          ) {
            try {
              recognition.start();
            } catch (error) {
              console.error(error);
            }
          }
        }, 500);
      }
    };

    try {
      recognition.start();
    } catch (error) {
      console.error(error);
      recognitionFailed = true;
      status.textContent =
        'Не удалось запустить распознавание речи.';
    }
  }

  async function startRecording() {
    try {
      if (
        !navigator.mediaDevices ||
        !navigator.mediaDevices.getUserMedia ||
        !window.MediaRecorder
      ) {
        throw new Error(
          'Запись звука не поддерживается браузером.'
        );
      }

      stream = await navigator.mediaDevices.getUserMedia({
        audio: true
      });

      chunks = [];

      const options = {};

      if (MediaRecorder.isTypeSupported('audio/webm')) {
        options.mimeType = 'audio/webm';
      }

      recorder = new MediaRecorder(stream, options);

      recorder.ondataavailable = event => {
        if (event.data && event.data.size > 0) {
          chunks.push(event.data);
        }
      };

      recorder.onstop = async () => {
        try {
          const blob = new Blob(chunks, {
            type: recorder.mimeType || 'audio/webm'
          });

          if (!blob.size) {
            throw new Error('Запись получилась пустой.');
          }

          const record = {
            id: 'voice-' + Date.now(),
            blob,
            createdAt: Date.now(),
            text: thoughtInput.value.trim(),
            category: categoryInput.value
          };

          await saveRecording(record);
          await showRecording(record);

          status.textContent =
            'Голосовая запись сохранена.';

        } catch (error) {
          console.error(error);
          status.textContent =
            'Не удалось сохранить запись.';
        } finally {
          if (stream) {
            stream.getTracks().forEach(track => track.stop());
            stream = null;
          }

          recordBtn.disabled = false;
          recordBtn.textContent = '🎙 Записать голос';
        }
      };

      recorder.start();

      recordBtn.disabled = false;
      recordBtn.textContent = '■ Остановить запись';

      startSpeechRecognition();

      if (!SpeechAPI) {
        status.textContent =
          'Идёт запись. Распознавание речи не поддерживается.';
      }

    } catch (error) {
      console.error(error);

      status.textContent =
        'Не удалось начать запись. Проверьте разрешение микрофона.';

      if (stream) {
        stream.getTracks().forEach(track => track.stop());
        stream = null;
      }

      recordBtn.textContent = '🎙 Записать голос';
      recordBtn.disabled = false;
    }
  }

  recordBtn.addEventListener('click', async () => {
    if (recorder && recorder.state === 'recording') {
      recordBtn.disabled = true;
      status.textContent = 'Сохраняем запись...';

      stopSpeechRecognition();
      recorder.stop();
      return;
    }

    thoughtInput.value = '';
    finalTranscript = '';

    recordBtn.disabled = true;
    await startRecording();

    if (!recorder || recorder.state !== 'recording') {
      recordBtn.disabled = false;
    }
  });

  deleteBtn.addEventListener('click', async () => {
    if (!pendingVoiceId) return;

    try {
      await deleteRecording(pendingVoiceId);
      await showRecording(null);

      status.textContent = 'Запись удалена.';
    } catch (error) {
      console.error(error);
      status.textContent = 'Не удалось удалить запись.';
    }
  });

  addThoughtBtn.addEventListener('click', () => {
    const text = thoughtInput.value.trim();
    const category = categoryInput.value;
    const voiceId = pendingVoiceId;

    if (!text || !voiceId) return;

    setTimeout(async () => {
      try {
        const library = JSON.parse(
          localStorage.getItem(LIBRARY_KEY) || '[]'
        );

        for (let i = library.length - 1; i >= 0; i--) {
          if (
            library[i].text === text &&
            library[i].category === category
          ) {
            library[i].voiceId = voiceId;

            localStorage.setItem(
              LIBRARY_KEY,
              JSON.stringify(library)
            );

            const record = await getRecording(voiceId);

            if (record) {
              record.text = text;
              record.category = category;
              await saveRecording(record);
            }

            status.textContent =
              'Мысль и голосовая запись сохранены.';
            break;
          }
        }
      } catch (error) {
        console.error(error);
        status.textContent =
          'Не удалось связать запись с мыслью.';
      }
    }, 150);
  }, true);

  openDatabase()
    .then(async database => {
      db = database;
      recordBtn.disabled = false;

      status.textContent = 'Диктофон готов к работе.';

      const latest = await getLatestRecording();

      if (latest) {
        await showRecording(latest);
      }
    })
    .catch(error => {
      console.error(error);

      status.textContent =
        'Не удалось открыть хранилище аудиозаписей.';
    });
}
