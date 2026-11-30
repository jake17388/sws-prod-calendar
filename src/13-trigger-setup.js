// ── Trigger setup ───────────────────────────────────────────────────────────
// One place that installs every time-driven trigger this script needs, so
// there's a single thing to run after a deploy that adds or changes one. Run
// from the Apps Script editor: Run > setupAllTriggers.
//
// Running this repeatedly won't stack duplicate triggers.
function setupAllTriggers() {
  ensureSquarecoilRefreshTrigger();
  ensureBackupTrigger();
  ensureJobTimeAutoStopTrigger();
  const summary = ScriptApp.getProjectTriggers()
    .map(t => t.getHandlerFunction())
    .join(', ');
  Logger.log('Triggers installed: %s', summary);
  return summary;
}

// Normal app traffic self-heals operational triggers at most once per hour, so
// a deploy never depends on someone remembering an Apps Script editor step.
// Failure is recorded for Admins but does not block the production calendar.
function ensureOperationalTriggersOnce() {
  const cache = CacheService.getScriptCache();
  const cacheKey = 'operational_triggers_checked_v2';
  if (cache.get(cacheKey)) return;
  try {
    ensureJobTimeAutoStopTrigger();
    ensureSquarecoilRefreshTrigger();
    ensureBackupTrigger();
    clearOperationalFailure('trigger-setup');
    cache.put(cacheKey, '1', 3600);
  } catch (err) {
    recordOperationalFailure('trigger-setup', err);
  }
}

function ensureJobTimeAutoStopTrigger() {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const handler = 'scheduledJobTimeAutoStop';
    const exists = ScriptApp.getProjectTriggers().some(trigger => trigger.getHandlerFunction() === handler);
    if (!exists) ScriptApp.newTrigger(handler).timeBased().everyMinutes(1).create();
  } finally {
    lock.releaseLock();
  }
}

function ensureBackupTrigger() {
  const props = PropertiesService.getScriptProperties();
  const existing = ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === 'backupTrackingSpreadsheet');
  const scheduledHours = +(props.getProperty(BACKUP_TRIGGER_HOURS_PROP) || 0);
  if (existing.length === 1 && scheduledHours === BACKUP_INTERVAL_HOURS) return;
  existing.forEach(trigger => ScriptApp.deleteTrigger(trigger));
  ScriptApp.newTrigger('backupTrackingSpreadsheet').timeBased().everyHours(BACKUP_INTERVAL_HOURS).create();
  props.setProperty(BACKUP_TRIGGER_HOURS_PROP, String(BACKUP_INTERVAL_HOURS));
  Logger.log('Tracking backup trigger set to every %s hour(s).', BACKUP_INTERVAL_HOURS);
}
