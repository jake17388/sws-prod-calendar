import { fetchSquarecoilStatus, refreshSquarecoilFilesNow } from '../api.js';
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
  if (status.apiStatus === 'missing') setHint('Add SQUARECOIL_API_KEY in Apps Script properties to enable read-only API downloads.');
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

export function initSquarecoilSettings() {
  document.getElementById('squarecoil-refresh-btn').addEventListener('click', handleRefresh);
}
