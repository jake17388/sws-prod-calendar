import { fetchSquarecoilStatus, refreshSquarecoilFilesNow, saveSquarecoilApiKey } from '../api.js';
import { currentDepartment } from '../auth.js';
import { showToast } from '../toast.js';

function isAdmin() {
  return currentDepartment() === 'Admin';
}

function setHint(text) {
  document.getElementById('squarecoil-hint').textContent = text;
}

function renderStatus(status) {
  const connected = !!status.connected;
  const statusText = document.getElementById('squarecoil-status-text');
  statusText.textContent = status.apiStatus === 'read' ? 'Connected (read-only API)'
    : connected ? 'Connected (legacy PDF lookup)' : 'Not connected';
  statusText.classList.toggle('connected', connected);
  document.getElementById('squarecoil-refresh-btn').hidden = !connected;
  if (status.apiStatus === 'missing') setHint('Set a key with Read access to enable SquareCoil API downloads.');
  if (status.apiStatus === 'access') setHint('SquareCoil rejected the key. Production Files require a key with Read access.');
  if (status.apiStatus === 'unavailable') setHint('Could not verify the SquareCoil API key.');
}

export function refreshSquarecoilSettingsUI() {
  const section = document.getElementById('squarecoil-settings-section');
  const admin = isAdmin();
  section.hidden = !admin;
  if (!admin) return Promise.resolve();

  setHint('');
  return fetchSquarecoilStatus()
    .then(renderStatus)
    .catch(() => setHint('Could not load Squarecoil status'));
}

function handleRefresh() {
  const button = document.getElementById('squarecoil-refresh-btn');
  setHint('Queuing a Production Files refresh…');
  button.disabled = true;
  return refreshSquarecoilFilesNow()
    .then(res => {
      if (!res.success) { setHint(res.error || 'Refresh failed'); return; }
      setHint('Refresh queued');
      showToast('Production Files refresh queued');
      setTimeout(() => setHint(''), 1500);
    })
    .catch(() => setHint('Network error — try again'))
    .finally(() => { button.disabled = false; });
}

async function handleKeySave(event) {
  event.preventDefault();
  if (!isAdmin()) return;
  const input = document.getElementById('squarecoil-api-key');
  const button = document.getElementById('squarecoil-key-save');
  const key = input.value.trim();
  event.currentTarget.reset();
  if (!key) return;
  input.disabled = true;
  button.disabled = true;
  setHint('Verifying the SquareCoil key…');
  try {
    const result = await saveSquarecoilApiKey(key);
    if (!result.success) {
      setHint(result.message || 'Could not save the key.');
      return;
    }
    renderStatus(result);
    document.getElementById('squarecoil-key-settings').open = false;
    setHint('Read-only connection verified and saved.');
  } catch (err) {
    setHint('Could not confirm that the key was saved. Reopen Settings to check the connection.');
  } finally {
    input.disabled = false;
    button.disabled = false;
  }
}

export function initSquarecoilSettings() {
  document.getElementById('squarecoil-refresh-btn').addEventListener('click', handleRefresh);
  document.getElementById('squarecoil-key-form').addEventListener('submit', handleKeySave);
}
