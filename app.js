const apiKeyInput = document.getElementById('api-key');
const toggleKeyBtn = document.getElementById('toggle-key-visibility');
const todoInput = document.getElementById('todo-input');
const micBtn = document.getElementById('mic-btn');
const micIcon = document.getElementById('mic-icon');
const micLabel = document.getElementById('mic-label');
const analyzeBtn = document.getElementById('analyze-btn');
const clearBtn = document.getElementById('clear-btn');
const statusEl = document.getElementById('status');

const QUADRANTS = ['do', 'plan', 'delegate', 'delete'];

const API_KEY_STORAGE_KEY = 'eisenhower_openai_api_key';

// --- API key persistence ---
const savedKey = localStorage.getItem(API_KEY_STORAGE_KEY);
if (savedKey) apiKeyInput.value = savedKey;

apiKeyInput.addEventListener('input', () => {
  localStorage.setItem(API_KEY_STORAGE_KEY, apiKeyInput.value.trim());
});

toggleKeyBtn.addEventListener('click', () => {
  apiKeyInput.type = apiKeyInput.type === 'password' ? 'text' : 'password';
});

// --- Clear ---
clearBtn.addEventListener('click', () => {
  todoInput.value = '';
  setStatus('');
  QUADRANTS.forEach(q => {
    document.getElementById(`list-${q}`).innerHTML = '';
  });
});

// --- Speech recognition (Web Speech API) ---
const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
let recognition = null;
let isRecording = false;

if (SpeechRecognition) {
  recognition = new SpeechRecognition();
  recognition.lang = 'nl-NL';
  recognition.continuous = true;
  recognition.interimResults = true;

  recognition.addEventListener('result', (event) => {
    let finalTranscript = '';
    for (let i = event.resultIndex; i < event.results.length; i++) {
      if (event.results[i].isFinal) {
        finalTranscript += event.results[i][0].transcript;
      }
    }
    if (finalTranscript) {
      const separator = todoInput.value && !todoInput.value.endsWith('\n') ? ', ' : '';
      todoInput.value += separator + finalTranscript.trim();
    }
  });

  recognition.addEventListener('end', () => {
    stopRecordingUI();
  });

  recognition.addEventListener('error', (event) => {
    setStatus(`Spraakherkenning fout: ${event.error}`, 'error');
    stopRecordingUI();
  });
} else {
  micBtn.disabled = true;
  micBtn.title = 'Spraakherkenning wordt niet ondersteund in deze browser';
}

micBtn.addEventListener('click', () => {
  if (!recognition) return;
  if (isRecording) {
    recognition.stop();
  } else {
    todoInput.focus();
    recognition.start();
    isRecording = true;
    micBtn.classList.add('recording');
    micIcon.textContent = '⏹';
    micLabel.textContent = 'Stop opname';
    setStatus('Aan het luisteren...');
  }
});

function stopRecordingUI() {
  isRecording = false;
  micBtn.classList.remove('recording');
  micIcon.textContent = '🎤';
  micLabel.textContent = 'Spreek in';
}

// --- Analyze with ChatGPT ---
analyzeBtn.addEventListener('click', analyzeTodos);

const SYSTEM_PROMPT = `Je bent een assistent die een lijst met taken van de gebruiker analyseert en indeelt volgens de Eisenhower Matrix.
De vier categorieen zijn:
- "do": belangrijk EN urgent
- "plan": belangrijk maar NIET urgent
- "delegate": NIET belangrijk maar wel urgent
- "delete": NIET belangrijk en NIET urgent

Splits de invoer van de gebruiker op in losse, concrete taken (ook als ze aan elkaar geschreven zijn of gescheiden zijn door komma's of nieuwe regels).
Beoordeel elke taak zelfstandig op belangrijkheid en urgentie op basis van gezond verstand en eventuele aanwijzingen in de tekst (zoals deadlines).

Antwoord ALLEEN met geldige JSON in exact dit formaat, zonder uitleg eromheen:
{
  "do": ["taak 1", "taak 2"],
  "plan": ["taak 3"],
  "delegate": ["taak 4"],
  "delete": ["taak 5"]
}
Elke array mag leeg zijn. Gebruik dezelfde taal als de gebruiker voor de taakomschrijvingen.`;

async function analyzeTodos() {
  const apiKey = apiKeyInput.value.trim();
  const text = todoInput.value.trim();

  if (!apiKey) {
    setStatus('Vul eerst je OpenAI API key in.', 'error');
    apiKeyInput.focus();
    return;
  }
  if (!text) {
    setStatus('Typ of spreek eerst een aantal taken in.', 'error');
    todoInput.focus();
    return;
  }

  setLoading(true);
  setStatus('ChatGPT analyseert je taken...');

  try {
    const response = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model: 'gpt-4o-mini',
        response_format: { type: 'json_object' },
        temperature: 0.2,
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          { role: 'user', content: text }
        ]
      })
    });

    if (!response.ok) {
      const errBody = await response.json().catch(() => null);
      const message = errBody?.error?.message || `HTTP ${response.status}`;
      throw new Error(message);
    }

    const data = await response.json();
    const content = data.choices?.[0]?.message?.content;
    if (!content) throw new Error('Geen antwoord ontvangen van ChatGPT.');

    const parsed = JSON.parse(content);
    renderMatrix(parsed);
    setStatus('Klaar! Je taken zijn ingedeeld.', 'success');
  } catch (err) {
    console.error(err);
    setStatus(`Er ging iets mis: ${err.message}`, 'error');
  } finally {
    setLoading(false);
  }
}

function renderMatrix(result) {
  QUADRANTS.forEach(q => {
    const listEl = document.getElementById(`list-${q}`);
    listEl.innerHTML = '';
    const items = Array.isArray(result[q]) ? result[q] : [];
    items.forEach(item => {
      const li = document.createElement('li');
      li.textContent = item;
      listEl.appendChild(li);
    });
  });
}

function setLoading(loading) {
  analyzeBtn.disabled = loading;
  analyzeBtn.textContent = loading ? 'Bezig met analyseren...' : 'Analyseer met ChatGPT';
}

function setStatus(message, type = '') {
  statusEl.textContent = message;
  statusEl.className = `status ${type}`;
}
