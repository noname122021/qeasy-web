// BLE Constants
const SERVICE_UUID = '0000ffea-0000-1000-8000-00805f9b34fb';
const CHAR_UUID = '0000ffeb-0000-1000-8000-00805f9b34fb';
const TARGET_NAMES = [{ namePrefix: 'H3102' }, { namePrefix: 'Qeasy' }];

// State
const state = {
  connected: false,
  running: false,
  duration: 20, // min
  remainingSec: 20 * 60,
  endTime: null, // Timestamp for accurate background/screen-off timekeeping
  mode: 1, // 1..7
  intensity: 1, // 1..7
  device: null,
  characteristic: null,
  timer: null,
  reconnecting: false
};

// UI Elements
const $ = (id) => document.getElementById(id);
const ui = {
  connectBtn: $('btnConnect'),
  statusDot: $('statusDot'),
  statusText: $('statusText'),
  timerText: $('timerText'),
  timerStatus: $('timerStatus'),
  timerProgress: $('timerProgress'),
  lblIntensity: $('lblIntensity'),
  btnDec: $('btnIntensityDec'),
  btnInc: $('btnIntensityInc'),
  toggleBtn: $('btnToggleMassage'),
  actionText: $('btnActionText'),
  logPre: $('logTerminal'),
  clearBtn: $('btnClearConsole')
};

// Logger (compact)
function log(msg, type = '') {
  const time = new Date().toTimeString().split(' ')[0];
  const prefix = type ? `[${type}] ` : '';
  ui.logPre.textContent += `[${time}] ${prefix}${msg}\n`;
  ui.logPre.scrollTop = ui.logPre.scrollHeight;
}

// Hex Helper
const toHex = (buf) => Array.from(buf, b => b.toString(16).padStart(2, '0').toUpperCase()).join(' ');

// BLE Packet Builder: [0x08, opcode, mode, intensity, duration, 0x80]
async function sendCommand(opcode, mode = state.mode, intensity = state.intensity, duration = state.duration) {
  const packet = new Uint8Array([0x08, opcode, mode, intensity, duration, 0x80]);
  log(`${toHex(packet)} (Op:${opcode} M:${mode} I:${intensity} T:${duration})`, 'TX');

  if (!state.characteristic) return;

  try {
    if (state.characteristic.writeValueWithResponse) {
      await state.characteristic.writeValueWithResponse(packet);
    } else {
      await state.characteristic.writeValue(packet);
    }
  } catch (err) {
    log(`Write error: ${err.message}`, 'ERR');
  }
}

// Connect / Disconnect
async function toggleConnection() {
  if (state.connected) {
    disconnectDevice(false);
    return;
  }

  if (!navigator.bluetooth) {
    const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    if (isIOS) {
      const bluefyUrl = 'bluefy://open?url=' + encodeURIComponent(location.href);
      if (confirm('Web Bluetooth is not available in Safari.\n\nOpen this page in Bluefy browser?')) {
        location.href = bluefyUrl;
      }
    } else {
      alert('Web Bluetooth is not supported in this browser. Use Chrome or Edge.');
    }
    return;
  }

  try {
    // Check if Bluetooth adapter is available and enabled
    if (navigator.bluetooth.getAvailability) {
      const available = await navigator.bluetooth.getAvailability();
      if (!available) {
        alert('Bluetooth is turned off. Please enable Bluetooth in your device settings.');
        log('Bluetooth adapter is off or unavailable', 'ERR');
        return;
      }
    }

    log('Searching for Bluetooth device...', 'INFO');
    state.device = await navigator.bluetooth.requestDevice({
      filters: TARGET_NAMES,
      optionalServices: [SERVICE_UUID]
    });

    state.device.addEventListener('gattserverdisconnected', onDisconnected);
    await connectGatt();
  } catch (err) {
    const msg = err.message || String(err);
    log(`Connection error: ${msg}`, 'ERR');

    // Show visible feedback — don't silently swallow errors
    if (msg.includes('cancelled') || msg.includes('canceled')) {
      // User closed the device picker — no need for alert
    } else if (msg.includes('Bluetooth') || msg.includes('adapter')) {
      alert('Bluetooth is turned off or unavailable. Enable it in Settings and try again.');
    } else {
      alert('Connection failed: ' + msg);
    }
    disconnectDevice(false);
  }
}

// Internal GATT connector (re-used for reconnect)
async function connectGatt() {
  if (!state.device) return;
  const server = await state.device.gatt.connect();
  const service = await server.getPrimaryService(SERVICE_UUID);
  state.characteristic = await service.getCharacteristic(CHAR_UUID);

  await state.characteristic.startNotifications();
  state.characteristic.addEventListener('characteristicvaluechanged', (e) => {
    onNotification(new Uint8Array(e.target.value.buffer));
  });

  state.connected = true;
  state.reconnecting = false;
  updateConnectionUI();
  log(`Connected to ${state.device.name || 'Qeasy'}`, 'OK');

  // If was running before disconnect, restore active state to device
  if (state.running) {
    sendCommand(0x07);
  }
}

// Auto-reconnect on unexpected signal loss
async function onDisconnected() {
  if (!state.device) return;

  // If user didn't intentionally disconnect
  if (state.connected) {
    state.connected = false;
    state.characteristic = null;
    updateConnectionUI();
    log('Connection lost. Reconnecting...', 'WARN');

    state.reconnecting = true;
    try {
      await connectGatt();
    } catch {
      log('Auto-reconnect failed. Click Connect to retry.', 'ERR');
      disconnectDevice(false);
    }
  }
}

function disconnectDevice(intentional = true) {
  if (state.running) stopMassage();
  if (state.device?.gatt?.connected) state.device.gatt.disconnect();

  state.connected = false;
  state.reconnecting = false;
  if (intentional) state.device = null;
  state.characteristic = null;
  updateConnectionUI();
  log('Device disconnected', 'INFO');
}

// Notification Handler [0x09, code, 0x90, ...]
function onNotification(val) {
  log(toHex(val), 'RX');
  if (val.length >= 3 && val[0] === 0x09 && val[2] === 0x90) {
    if (val[1] === 0x00) {
      log('Session finished (timer elapsed)', 'OK');
    } else if (val[1] === 0x01) {
      log('Disconnected: pad contact lost or low battery', 'ERR');
    }
    stopMassage(false);
  }
}

// Start / Stop Session
function startMassage() {
  if (!state.connected) return;
  state.running = true;
  state.endTime = Date.now() + state.duration * 60 * 1000;
  tickTimer();
  updateRunningUI();

  // Opcode 7: Start
  sendCommand(0x07);

  clearInterval(state.timer);
  state.timer = setInterval(tickTimer, 1000);
}

// Accurate timestamp-based timer tick (resilient to mobile throttling/background)
function tickTimer() {
  if (!state.running || !state.endTime) return;
  const remaining = Math.max(0, Math.round((state.endTime - Date.now()) / 1000));
  state.remainingSec = remaining;
  updateTimerUI();

  if (remaining <= 0) {
    stopMassage();
  }
}

function stopMassage(sendCmd = true) {
  state.running = false;
  clearInterval(state.timer);
  state.timer = null;
  state.endTime = null;
  state.intensity = 1; // Reset to 1 per original APK behavior
  state.remainingSec = state.duration * 60;

  updateRunningUI();
  updateIntensityUI();
  updateTimerUI();

  if (sendCmd) {
    // Opcode 7 with zeroed parameters sent twice per original APK
    sendCommand(0x07, 0, 0, 0);
    setTimeout(() => sendCommand(0x07, 0, 0, 0), 1000);
  }
}

// UI State Updates
function updateConnectionUI() {
  ui.statusDot.classList.toggle('connected', state.connected);
  ui.statusText.textContent = state.connected ? 'Connected' : (state.reconnecting ? 'Reconnecting' : 'Disconnected');
  ui.connectBtn.textContent = state.connected ? 'Disconnect' : 'Connect';
  ui.connectBtn.classList.toggle('connected', state.connected);
  ui.toggleBtn.disabled = !state.connected;
}

function updateRunningUI() {
  ui.timerStatus.textContent = state.running ? 'Running' : 'Ready';
  ui.toggleBtn.classList.toggle('running', state.running);
  ui.actionText.textContent = state.running ? 'STOP' : 'START';
}

function updateTimerUI() {
  const m = Math.floor(state.remainingSec / 60);
  const s = state.remainingSec % 60;
  ui.timerText.textContent = `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;

  const total = state.duration * 60;
  const progress = total > 0 ? state.remainingSec / total : 0;
  const circumference = 2 * Math.PI * 70; // 439.82
  ui.timerProgress.style.strokeDashoffset = circumference * (1 - progress);
}

function updateIntensityUI() {
  ui.lblIntensity.textContent = `${state.intensity} / 7`;
  ui.btnDec.disabled = state.intensity <= 1;
  ui.btnInc.disabled = state.intensity >= 7;

  document.querySelectorAll('.gauge-bar').forEach((bar) => {
    bar.classList.toggle('active', parseInt(bar.dataset.val, 10) <= state.intensity);
  });
}

// Sync clock on page visibility change (when unlocking smartphone screen)
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && state.running) {
    tickTimer();
  }
});

// Register Service Worker for Offline / PWA support
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch((err) => {
      console.warn('SW registration failed:', err);
    });
  });
}

// Event Listeners
function init() {
  ui.connectBtn.addEventListener('click', toggleConnection);

  // Duration buttons
  document.querySelectorAll('.pill').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      if (state.running) return;
      document.querySelectorAll('.pill').forEach((p) => p.classList.remove('active'));
      btn.classList.add('active');
      state.duration = parseInt(btn.dataset.time, 10);
      state.remainingSec = state.duration * 60;
      updateTimerUI();
    });
  });

  // Modes
  document.querySelectorAll('.mode-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const m = parseInt(btn.dataset.mode, 10);
      if (state.mode === m) return;
      document.querySelectorAll('.mode-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');

      state.mode = m;
      state.intensity = 1; // Mode change resets intensity to 1 per original APK
      updateIntensityUI();

      if (state.running) sendCommand(0x03); // Opcode 3: Change Mode
    });
  });

  // Intensity controls
  const setIntensity = (val) => {
    state.intensity = Math.max(1, Math.min(7, val));
    updateIntensityUI();
    if (state.running) sendCommand(0x02); // Opcode 2: Change Intensity
  };

  ui.btnDec.addEventListener('click', () => setIntensity(state.intensity - 1));
  ui.btnInc.addEventListener('click', () => setIntensity(state.intensity + 1));

  document.querySelectorAll('.gauge-bar').forEach((bar) => {
    bar.addEventListener('click', () => setIntensity(parseInt(bar.dataset.val, 10)));
  });

  // Start / Stop
  ui.toggleBtn.addEventListener('click', () => {
    if (state.running) stopMassage();
    else startMassage();
  });

  // Diagnostics
  ui.clearBtn.addEventListener('click', () => (ui.logPre.textContent = ''));

  // Initial render
  updateConnectionUI();
  updateTimerUI();
  updateIntensityUI();
  log('Ready to connect', 'INFO');
}

document.addEventListener('DOMContentLoaded', init);
