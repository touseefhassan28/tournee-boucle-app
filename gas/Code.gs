/**
 * Tournée Boucle — Master Google Apps Script Backend
 * --------------------------------------------------
 * 1. Web App API (doGet / doPost) for the offline-first Android PWA
 * 2. Daily 6:00 PM Gmail parser (parseDailyEmail) reading tour & sender settings from Config tab
 * 3. One-click Master Sheet initializer (setupMasterSheet)
 *
 * Deployment:
 *   Deploy -> New deployment -> Web app
 *   Execute as: Me
 *   Who has access: Anyone
 */

const CONFIG = {
  TIMEZONE: 'Europe/Paris',
  // Optional push notifications via ntfy.sh (disabled by default; leave blank for in-app messages only)
  NTFY_TOPIC: '',
  DEFAULT_SENDER_EMAIL: 'noreply@estrepublicain.fr',
  DEFAULT_TOURS: [
    'BESANCON CENTRE - BOUCLE',
    'BESANCON BATTANT',
    'BESANCON MAIRIE LISTE',
  ],
  SHEETS: {
    CLIENTS: 'Clients',
    MESSAGES: 'Messages_Log',
    LOGS: 'Daily_Logs',
    MAG_STATUS: 'Mag_Status',
    CONFIG: 'Config',
  },
  STOPPED_ROW_COLOR: '#f4cccc',
};

const HEADERS = {
  Clients: [
    'id',
    'order',
    'street',
    'number',
    'name',
    'er_qty',
    'er_edition',
    'monde_qty',
    'magazines',
    'mag_day',
    'days',
    'monde_days',
    'door_code',
    'note',
    'status',
    'email_alert',
  ],
  Messages_Log: ['date', 'tour', 'message_en', 'message_fr', 'pinned', 'type'],
  Daily_Logs: ['date', 'day', 'type', 'client_name', 'address', 'reason', 'note'],
  Mag_Status: ['week_start', 'batch', 'status', 'delivered_date', 'assigned_day'],
  Config: ['key', 'value', 'description'],
};

/* ============================================================================
 * 1. ONE-CLICK SETUP HELPERS
 * ========================================================================== */

/**
 * Run once from the Apps Script editor to create all 4 Master Sheet tabs
 * with clean headers (no merged cells) and seed the current week's Mag_Status.
 */
function setupMasterSheet() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();

  Object.keys(HEADERS).forEach((tabName) => {
    let sheet = ss.getSheetByName(tabName);
    if (!sheet) {
      sheet = ss.insertSheet(tabName);
    }
    const cols = HEADERS[tabName];
    const headerRange = sheet.getRange(1, 1, 1, cols.length);
    const existing = headerRange.getValues()[0];
    const isEmpty = existing.every((v) => String(v).trim() === '');

    if (isEmpty) {
      headerRange.setValues([cols]);
      headerRange.setFontWeight('bold');
      headerRange.setBackground('#e8eaed');
      sheet.setFrozenRows(1);
    } else if (tabName === CONFIG.SHEETS.CLIENTS || tabName === CONFIG.SHEETS.MAG_STATUS) {
      const existingHeaders = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map((v) => String(v).trim());
      cols.forEach((colName) => {
        if (existingHeaders.indexOf(colName) === -1) {
          const nextCol = sheet.getLastColumn() + 1;
          const cell = sheet.getRange(1, nextCol);
          cell.setValue(colName);
          cell.setFontWeight('bold');
          cell.setBackground('#e8eaed');
        }
      });
    }
  });

  ensureDefaultConfig_(ss);
  ensureCurrentWeekMagStatus_(ss);
  Logger.log('Master Sheet setup complete.');
}

function ensureDefaultConfig_(ss) {
  const sheet = ss.getSheetByName(CONFIG.SHEETS.CONFIG);
  if (!sheet) return;

  const existing = readRecords_(sheet);
  const defaults = [
    [
      'tour_names',
      CONFIG.DEFAULT_TOURS.join(', '),
      'Comma-separated tour names to parse from Message coiffe emails',
    ],
    [
      'sender_email',
      CONFIG.DEFAULT_SENDER_EMAIL,
      'Sender email address for daily Message coiffe emails',
    ],
  ];

  defaults.forEach(([key, value, description]) => {
    const found = existing.some((r) => String(r.key || '').trim() === key);
    if (!found) {
      sheet.appendRow([key, value, description]);
    }
  });
}

function readAppConfig_(ss) {
  const sheet = ss.getSheetByName(CONFIG.SHEETS.CONFIG);
  const map = {};
  if (sheet) {
    readRecords_(sheet).forEach((r) => {
      const k = String(r.key || '').trim();
      if (k) map[k] = String(r.value || '').trim();
    });
  }

  const rawTours = map.tour_names || '';
  const tours = rawTours
    ? rawTours
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean)
    : CONFIG.DEFAULT_TOURS.slice();

  const senderEmail = map.sender_email || CONFIG.DEFAULT_SENDER_EMAIL;
  const mairieCount = map.mairie_count !== undefined && map.mairie_count !== '' ? Number(map.mairie_count) : null;
  return { tours, senderEmail, mairieCount };
}

function upsertConfigValue_(ss, key, value, description) {
  let sheet = ss.getSheetByName(CONFIG.SHEETS.CONFIG);
  if (!sheet) {
    sheet = ss.insertSheet(CONFIG.SHEETS.CONFIG);
    sheet.getRange(1, 1, 1, HEADERS.Config.length).setValues([HEADERS.Config]);
  }
  const lastRow = sheet.getLastRow();
  if (lastRow >= 2) {
    const keys = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
    for (let i = 0; i < keys.length; i++) {
      if (String(keys[i][0] || '').trim() === key) {
        sheet.getRange(i + 2, 2).setValue(value);
        return;
      }
    }
  }
  sheet.appendRow([key, value, description || '']);
}

/**
 * Run once to create the daily 6:00 PM - 7:00 PM (Europe/Paris) trigger
 * for parseDailyEmail(). Removes existing duplicates first.
 */
function installDailyTrigger() {
  const triggers = ScriptApp.getProjectTriggers();
  triggers.forEach((t) => {
    if (t.getHandlerFunction() === 'parseDailyEmail') {
      ScriptApp.deleteTrigger(t);
    }
  });

  ScriptApp.newTrigger('parseDailyEmail')
    .timeBased()
    .everyDays(1)
    .atHour(18)
    .inTimezone(CONFIG.TIMEZONE)
    .create();

  Logger.log('Daily 18:00 Europe/Paris trigger installed for parseDailyEmail.');
}

/* ============================================================================
 * 2. WEB APP ENDPOINTS (doGet / doPost)
 * ========================================================================== */

function doGet(e) {
  try {
    const action = (e && e.parameter && e.parameter.action) || 'getAll';

    if (action === 'ping') {
      return jsonResponse_({ ok: true, status: 'ready', serverTime: nowIso_() });
    }

    if (action === 'getAll') {
      const ss = SpreadsheetApp.getActiveSpreadsheet();
      ensureCurrentWeekMagStatus_(ss);

      const clients = readRecords_(ss.getSheetByName(CONFIG.SHEETS.CLIENTS))
        .filter((c) => normalizeStatus_(c.status) !== 'Stopped')
        .map((c) => ({
          id: String(c.id || '').trim(),
          order: Number(c.order) || 0,
          street: String(c.street || '').trim(),
          number: String(c.number || '').trim(),
          name: String(c.name || '').trim(),
          er_qty: Number(c.er_qty) || 0,
          er_edition: String(c.er_edition || '').trim(),
          monde_qty: Number(c.monde_qty) || 0,
          magazines: String(c.magazines || '').trim(),
          mag_day: String(c.mag_day || '').trim(),
          days: String(c.days || 'LMMJVSD').trim(),
          monde_days: String(c.monde_days || '').trim(),
          door_code: String(c.door_code || '').trim(),
          note: String(c.note || '').trim(),
          status: normalizeStatus_(c.status) || 'Active',
          email_alert: String(c.email_alert || '').trim(),
        }))
        .sort((a, b) => a.order - b.order);

      const allMessages = readRecords_(ss.getSheetByName(CONFIG.SHEETS.MESSAGES))
        .map((m, idx) => {
          const en = String(m.message_en || m.text_en || '').trim();
          const fr = String(m.message_fr || m.text_fr || '').trim();
          return {
            row: idx + 2,
            date: formatDateValue_(m.date),
            tour: String(m.tour || '').trim(),
            message_en: en,
            message_fr: fr,
            text_en: en,
            text_fr: fr,
            pinned: toBoolean_(m.pinned),
            type: String(m.type || 'General').trim(),
          };
        })
        .filter((m) => m.message_en || m.message_fr);

      const messages = allMessages.slice(-30).reverse();

      const currentWeekStart = getMondayIso_(new Date());
      const magStatus = readRecords_(ss.getSheetByName(CONFIG.SHEETS.MAG_STATUS))
        .map((r) => ({
          week_start: formatDateValue_(r.week_start),
          batch: String(r.batch || '').trim(),
          status: String(r.status || 'Pending').trim(),
          delivered_date: formatDateValue_(r.delivered_date),
          assigned_day: String(r.assigned_day || '').trim(),
        }))
        .filter((r) => r.batch && (r.week_start >= currentWeekStart || r.status === 'Pending' || r.status === 'Postponed'));

      const appConfig = readAppConfig_(ss);
      return jsonResponse_({
        ok: true,
        serverTime: nowIso_(),
        weekStart: currentWeekStart,
        mairieCount: appConfig.mairieCount,
        clients,
        messages,
        magStatus,
      });
    }

    return jsonResponse_({ ok: false, error: 'Unknown GET action: ' + action });
  } catch (err) {
    return jsonResponse_({ ok: false, error: String(err && err.message ? err.message : err) });
  }
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(15000);

    const raw = (e && e.postData && e.postData.contents) || '{}';
    const body = JSON.parse(raw);
    const action = body.action;
    const ss = SpreadsheetApp.getActiveSpreadsheet();

    if (action === 'saveOrder') {
      return jsonResponse_(handleSaveOrder_(ss, body));
    }

    if (action === 'logMissed') {
      return jsonResponse_(handleLogMissed_(ss, body));
    }

    if (action === 'completeTour') {
      return jsonResponse_(handleCompleteTour_(ss, body));
    }

    if (action === 'updateMagStatus') {
      return jsonResponse_(handleUpdateMagStatus_(ss, body));
    }

    if (action === 'addClient') {
      return jsonResponse_(handleAddClient_(ss, body));
    }

    if (action === 'updateClient') {
      return jsonResponse_(handleUpdateClient_(ss, body));
    }

    if (action === 'stopClient') {
      return jsonResponse_(handleStopClient_(ss, body));
    }

    if (action === 'undoStopClient') {
      return jsonResponse_(handleUndoStopClient_(ss, body));
    }

    if (action === 'dismissAlert') {
      return jsonResponse_(handleDismissMessagePin_(ss, body));
    }

    return jsonResponse_({ ok: false, error: 'Unknown POST action: ' + action });
  } catch (err) {
    return jsonResponse_({ ok: false, error: String(err && err.message ? err.message : err) });
  } finally {
    try {
      lock.releaseLock();
    } catch (_) {}
  }
}

function handleSaveOrder_(ss, body) {
  const sheet = ss.getSheetByName(CONFIG.SHEETS.CLIENTS);
  if (!sheet) throw new Error('Clients sheet not found');

  const updates = Array.isArray(body.updates)
    ? body.updates
    : body.id
      ? [{ id: body.id, order: body.order, status: body.status || 'Active' }]
      : [];

  if (!updates.length) {
    return { ok: false, error: 'No updates provided' };
  }

  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return { ok: true, updated: 0 };

  const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
  const idCol = headers.indexOf('id') + 1;
  const orderCol = headers.indexOf('order') + 1;
  const statusCol = headers.indexOf('status') + 1;

  const data = sheet.getRange(2, 1, lastRow - 1, sheet.getLastColumn()).getValues();
  const updateMap = {};
  updates.forEach((u) => {
    if (u && u.id != null) updateMap[String(u.id).trim()] = u;
  });

  let updatedCount = 0;
  for (let i = 0; i < data.length; i++) {
    const rowId = String(data[i][idCol - 1] || '').trim();
    const u = updateMap[rowId];
    if (!u) continue;

    const rowNum = i + 2;
    if (u.order !== undefined && orderCol > 0) {
      sheet.getRange(rowNum, orderCol).setValue(Number(u.order));
    }
    if (statusCol > 0) {
      const currentStatus = normalizeStatus_(data[i][statusCol - 1]);
      const nextStatus = u.status ? normalizeStatus_(u.status) : currentStatus === 'New' ? 'Active' : currentStatus;
      sheet.getRange(rowNum, statusCol).setValue(nextStatus);
    }
    updatedCount++;
  }

  return { ok: true, updated: updatedCount };
}

function handleLogMissed_(ss, body) {
  const sheet = ss.getSheetByName(CONFIG.SHEETS.LOGS);
  if (!sheet) throw new Error('Daily_Logs sheet not found');

  const dateStr = body.date || todayIso_();
  const dayStr = body.day || todayShortDay_();
  sheet.appendRow([
    dateStr,
    dayStr,
    'Missed',
    String(body.client_name || '').trim(),
    String(body.address || '').trim(),
    String(body.reason || 'Other').trim(),
    String(body.note || '').trim(),
  ]);

  return { ok: true };
}

function handleCompleteTour_(ss, body) {
  const sheet = ss.getSheetByName(CONFIG.SHEETS.LOGS);
  if (!sheet) throw new Error('Daily_Logs sheet not found');

  const dateStr = body.date || todayIso_();
  const dayStr = body.day || todayShortDay_();
  sheet.appendRow([
    dateStr,
    dayStr,
    'Tour Complete',
    'ALL',
    '',
    'Completed',
    String(body.note || '0 missed').trim(),
  ]);

  return { ok: true };
}

function handleUpdateMagStatus_(ss, body) {
  const sheet = ss.getSheetByName(CONFIG.SHEETS.MAG_STATUS);
  if (!sheet) throw new Error('Mag_Status sheet not found');

  // Ensure assigned_day column exists on older sheets
  const headerRow = sheet.getRange(1, 1, 1, Math.max(sheet.getLastColumn(), 1)).getValues()[0].map((h) => String(h).trim());
  if (headerRow.indexOf('assigned_day') === -1) {
    const nextCol = sheet.getLastColumn() + 1;
    const cell = sheet.getRange(1, nextCol);
    cell.setValue('assigned_day');
    cell.setFontWeight('bold');
    cell.setBackground('#e8eaed');
  }

  const weekStart = String(body.week_start || getMondayIso_(new Date())).trim();
  const batch = String(body.batch || '').trim();
  const status = String(body.status || 'Delivered').trim();
  const deliveredDate = status === 'Delivered' ? body.delivered_date || todayIso_() : '';
  const assignedDay = status === 'Pending' ? String(body.assigned_day || '').trim() : '';

  if (!batch) throw new Error('Missing batch name');

  const lastRow = sheet.getLastRow();
  if (lastRow >= 2) {
    const rows = sheet.getRange(2, 1, lastRow - 1, Math.max(sheet.getLastColumn(), 5)).getValues();
    for (let i = 0; i < rows.length; i++) {
      const rWeek = formatDateValue_(rows[i][0]);
      const rBatch = String(rows[i][1] || '').trim();
      if (rWeek === weekStart && rBatch === batch) {
        sheet.getRange(i + 2, 3, 1, 3).setValues([[status, deliveredDate, assignedDay]]);
        return { ok: true, week_start: weekStart, batch, status, delivered_date: deliveredDate, assigned_day: assignedDay };
      }
    }
  }

  sheet.appendRow([weekStart, batch, status, deliveredDate, assignedDay]);
  return { ok: true, week_start: weekStart, batch, status, delivered_date: deliveredDate, assigned_day: assignedDay };
}

function handleAddClient_(ss, body) {
  const sheet = ss.getSheetByName(CONFIG.SHEETS.CLIENTS);
  if (!sheet) throw new Error('Clients sheet not found');

  const c = body.client || body;
  const existing = readRecords_(sheet);
  const maxOrder = existing.reduce((m, r) => Math.max(m, Number(r.order) || 0), 0);

  const id = String(c.id || 'c_' + new Date().getTime()).trim();
  const order = c.order !== undefined && c.order !== '' ? Number(c.order) : maxOrder + 10;
  const status = normalizeStatus_(c.status || 'Active');

  const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map((h) => String(h).trim());
  const rowObj = {
    id,
    order,
    street: String(c.street || '').trim(),
    number: String(c.number || '').trim(),
    name: String(c.name || '').trim(),
    er_qty: Number(c.er_qty) || 0,
    er_edition: String(c.er_edition || '').trim(),
    monde_qty: Number(c.monde_qty) || 0,
    magazines: String(c.magazines || '').trim(),
    mag_day: String(c.mag_day || '').trim(),
    days: String(c.days || 'LMMJVSD').trim(),
    monde_days: String(c.monde_days || '').trim(),
    door_code: String(c.door_code || '').trim(),
    note: String(c.note || '').trim(),
    status,
    email_alert: String(c.email_alert || '').trim(),
  };
  sheet.appendRow(headers.map((h) => (rowObj[h] !== undefined ? rowObj[h] : '')));

  return { ok: true, id, order };
}

function handleUpdateClient_(ss, body) {
  const sheet = ss.getSheetByName(CONFIG.SHEETS.CLIENTS);
  if (!sheet) throw new Error('Clients sheet not found');

  const c = body.client || body;
  const targetId = String(c.id || '').trim();
  if (!targetId) throw new Error('Missing client id');

  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return { ok: false, error: 'Clients sheet is empty' };

  const lastCol = sheet.getLastColumn();
  const headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0].map((h) => String(h).trim());
  const idIdx = headers.indexOf('id');
  const data = sheet.getRange(2, 1, lastRow - 1, lastCol).getValues();

  const editableFields = [
    'street',
    'number',
    'name',
    'er_qty',
    'er_edition',
    'monde_qty',
    'magazines',
    'mag_day',
    'days',
    'monde_days',
    'door_code',
    'note',
    'status',
    'email_alert',
  ];

  for (let i = 0; i < data.length; i++) {
    if (String(data[i][idIdx] || '').trim() !== targetId) continue;
    const rowNum = i + 2;
    const rowVals = data[i].slice();

    editableFields.forEach((field) => {
      const colIdx = headers.indexOf(field);
      if (colIdx === -1 || c[field] === undefined) return;
      if (field === 'er_qty' || field === 'monde_qty') {
        rowVals[colIdx] = Number(c[field]) || 0;
      } else if (field === 'status') {
        rowVals[colIdx] = normalizeStatus_(c[field]);
      } else {
        rowVals[colIdx] = String(c[field] || '').trim();
      }
    });

    sheet.getRange(rowNum, 1, 1, lastCol).setValues([rowVals]);
    const statusIdx = headers.indexOf('status');
    if (statusIdx !== -1) {
      if (normalizeStatus_(rowVals[statusIdx]) === 'Stopped') {
        sheet.getRange(rowNum, 1, 1, lastCol).setBackground(CONFIG.STOPPED_ROW_COLOR);
      } else {
        sheet.getRange(rowNum, 1, 1, lastCol).setBackground(null);
      }
    }
    return { ok: true, id: targetId };
  }

  return { ok: false, error: 'Client not found: ' + targetId };
}

function handleStopClient_(ss, body) {
  const sheet = ss.getSheetByName(CONFIG.SHEETS.CLIENTS);
  if (!sheet) throw new Error('Clients sheet not found');

  const targetId = String(body.id || '').trim();
  if (!targetId) throw new Error('Missing client id');

  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return { ok: false, error: 'Clients sheet is empty' };

  const lastCol = sheet.getLastColumn();
  const headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0].map((h) => String(h).trim());
  const idIdx = headers.indexOf('id');
  const statusIdx = headers.indexOf('status');
  const data = sheet.getRange(2, 1, lastRow - 1, lastCol).getValues();

  for (let i = 0; i < data.length; i++) {
    if (String(data[i][idIdx] || '').trim() !== targetId) continue;
    const rowNum = i + 2;
    if (statusIdx !== -1) sheet.getRange(rowNum, statusIdx + 1).setValue('Stopped');
    sheet.getRange(rowNum, 1, 1, lastCol).setBackground(CONFIG.STOPPED_ROW_COLOR);
    return { ok: true, id: targetId, status: 'Stopped' };
  }
  return { ok: false, error: 'Client not found: ' + targetId };
}

function handleUndoStopClient_(ss, body) {
  const sheet = ss.getSheetByName(CONFIG.SHEETS.CLIENTS);
  if (!sheet) throw new Error('Clients sheet not found');

  const targetId = String(body.id || '').trim();
  if (!targetId) throw new Error('Missing client id');

  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return { ok: false, error: 'Clients sheet is empty' };

  const lastCol = sheet.getLastColumn();
  const headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0].map((h) => String(h).trim());
  const idIdx = headers.indexOf('id');
  const statusIdx = headers.indexOf('status');
  const data = sheet.getRange(2, 1, lastRow - 1, lastCol).getValues();

  for (let i = 0; i < data.length; i++) {
    if (String(data[i][idIdx] || '').trim() !== targetId) continue;
    const rowNum = i + 2;
    if (statusIdx !== -1) sheet.getRange(rowNum, statusIdx + 1).setValue('Active');
    sheet.getRange(rowNum, 1, 1, lastCol).setBackground(null);
    return { ok: true, id: targetId, status: 'Active' };
  }
  return { ok: false, error: 'Client not found: ' + targetId };
}

function handleDismissMessagePin_(ss, body) {
  const sheet = ss.getSheetByName(CONFIG.SHEETS.MESSAGES);
  if (!sheet) throw new Error('Messages_Log sheet not found');
  const row = Number(body.row);
  if (row >= 2 && row <= sheet.getLastRow()) {
    sheet.getRange(row, 5).setValue(false);
  }
  return { ok: true };
}

/* ============================================================================
 * 3. DAILY 6:00 PM GMAIL PARSER & NTFY.SH ALERTS
 * ========================================================================== */

function parseDailyEmail() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const appConfig = readAppConfig_(ss);
  const query = 'from:' + appConfig.senderEmail + ' subject:"Message coiffe" is:unread';
  const threads = GmailApp.search(query, 0, 20);
  if (!threads.length) {
    Logger.log('No unread Message coiffe emails found for query: ' + query);
    return;
  }

  threads.forEach((thread) => {
    const messages = thread.getMessages();
    messages.forEach((msg) => {
      if (!msg.isUnread()) return;
      const bodyText = msg.getPlainBody() || stripHtml_(msg.getBody());
      const msgDate = Utilities.formatDate(msg.getDate(), CONFIG.TIMEZONE, 'yyyy-MM-dd');
      processEmailBody_(ss, bodyText, msgDate, appConfig.tours);
    });
    thread.markRead();
  });
}

/**
 * Helper for manual testing: paste any raw email text and run from Apps Script editor.
 */
function testParseEmailText(rawText) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const appConfig = readAppConfig_(ss);
  return processEmailBody_(ss, rawText, todayIso_(), appConfig.tours);
}

function processEmailBody_(ss, rawText, dateStr, configuredTours) {
  const text = String(rawText || '').replace(/\r\n/g, '\n');
  const tours = Array.isArray(configuredTours) && configuredTours.length ? configuredTours : CONFIG.DEFAULT_TOURS;
  const tourSections = splitByTours_(text, tours);

  const seenFreeMessages = {};
  const newAlertsForPush = [];
  const allMondeEntries = [];
  let hasDistributionSection = false;
  let hasMairieDistribution = false;
  let mairieCount = 0;

  const summary = {
    messagesLibres: 0,
    newSubs: 0,
    stops: 0,
    reactivated: 0,
    mondeUpdated: 0,
    mondeCleared: 0,
    mondeAdded: 0,
    mairieCount: null,
  };

  tourSections.forEach(({ tour, content }) => {
    const sections = parseTourSections_(content);

    // Track Distribution sur liste across tours
    if (sections.hasDistributionSection) {
      hasDistributionSection = true;
      if (sections.mondeEntries.length) {
        allMondeEntries.push(...sections.mondeEntries);
      }
      if (/MAIRIE\s+LISTE/i.test(tour)) {
        hasMairieDistribution = true;
        mairieCount += sections.mairieErCount;
      }
    }

    // 1. Messages libres (deduplicated across lines & tours)
    sections.messagesLibres.forEach((frLine) => {
      const key = normalizeKey_(frLine);
      if (!key || seenFreeMessages[key]) return;
      seenFreeMessages[key] = true;

      let enLine = frLine;
      try {
        enLine = LanguageApp.translate(frLine, 'fr', 'en');
      } catch (err) {
        Logger.log('Translation failed: ' + err);
      }

      const msgSheet = ss.getSheetByName(CONFIG.SHEETS.MESSAGES);
      if (msgSheet) {
        msgSheet.appendRow([dateStr, tour, enLine, frLine, true, 'General']);
      }
      newAlertsForPush.push({ tour, en: enLine, fr: frLine });
      summary.messagesLibres++;
    });

    // 2. Stops: "Fin de l'abonnement NE PLUS SERVIR" & "Début de suspension NE PLUS SERVIR"
    sections.stops.forEach((stop) => {
      if (markClientStopped_(ss, stop)) {
        summary.stops++;
      }
    });

    // 3. Reactivations: "A RELIVRER fin de la suspension / fin de l'adresse temporaire"
    sections.reactivations.forEach((sub) => {
      if (reactivateClient_(ss, sub)) {
        summary.reactivated++;
      } else {
        appendNewClient_(ss, sub);
        summary.newSubs++;
      }
    });

    // 4. New subscriptions: "NOUVEL ABONNEMENT"
    sections.newSubs.forEach((sub) => {
      if (appendNewClient_(ss, sub)) {
        summary.newSubs++;
      }
    });
  });

  // 5. Daily LE MONDE sync from Distribution sur liste (with safety guard)
  if (hasDistributionSection) {
    const mondeRes = syncLeMondeFromDistribution_(ss, allMondeEntries);
    summary.mondeUpdated = mondeRes.updated;
    summary.mondeCleared = mondeRes.cleared;
    summary.mondeAdded = mondeRes.added;
  }

  // 6. Daily BESANCON MAIRIE LISTE count (baseline: 18)
  if (hasMairieDistribution) {
    summary.mairieCount = mairieCount;
    upsertConfigValue_(
      ss,
      'mairie_count',
      mairieCount,
      'Latest daily BESANCON MAIRIE LISTE L\'Est Républicain count (baseline: 18)'
    );
    if (mairieCount !== 18) {
      const msgSheet = ss.getSheetByName(CONFIG.SHEETS.MESSAGES);
      if (msgSheet) {
        msgSheet.appendRow([
          dateStr,
          'BESANCON MAIRIE LISTE',
          'Mairie: ' + mairieCount + ' instead of 18',
          'Mairie : ' + mairieCount + ' au lieu de 18',
          true,
          'Mairie',
        ]);
      }
    }
  }

  // 7. Optional ntfy.sh push notification (disabled by default when NTFY_TOPIC is empty)
  if (newAlertsForPush.length && CONFIG.NTFY_TOPIC) {
    const payload = newAlertsForPush
      .map((a) => `${a.en}\n---\n${a.fr}`)
      .join('\n\n');
    sendNtfyAlert_('Tournee Alert', payload, 'high');
  }

  Logger.log('Email parse summary: ' + JSON.stringify(summary));
  return summary;
}

function splitByTours_(text, tours) {
  const tourList = Array.isArray(tours) && tours.length ? tours : CONFIG.DEFAULT_TOURS;
  const matches = [];
  tourList.forEach((tour) => {
    const regex = new RegExp('Tourn[ée]e\\s*:\\s*' + escapeRegex_(tour), 'i');
    const m = regex.exec(text);
    if (m) {
      matches.push({ tour, idx: m.index + m[0].length });
    } else {
      const idx = text.toUpperCase().indexOf(tour.toUpperCase());
      if (idx !== -1) matches.push({ tour, idx: idx + tour.length });
    }
  });

  if (!matches.length) {
    return [{ tour: tourList[0], content: text }];
  }

  matches.sort((a, b) => a.idx - b.idx);
  return matches.map((m, i) => {
    const end = i + 1 < matches.length ? matches[i + 1].idx : text.length;
    return { tour: m.tour, content: text.slice(m.idx, end) };
  });
}

/**
 * Parses a single tour block into structured sections based on the exact
 * L'Est Républicain "Message coiffe" headings:
 *  - Messages libres
 *  - Messages du jour NOUVEL ABONNEMENT
 *  - Messages du jour Début de suspension NE PLUS SERVIR ...
 *  - Messages du jour Fin de l'abonnement NE PLUS SERVIR
 *  - Messages du jour A RELIVRER ...
 *  - Messages du jour Distribution sur liste (IGNORED)
 */
function parseTourSections_(tourContent) {
  const out = {
    messagesLibres: [],
    newSubs: [],
    stops: [],
    reactivations: [],
    hasDistributionSection: false,
    mondeEntries: [],
    mairieErCount: 0,
  };

  const lines = String(tourContent || '').split('\n');
  let mode = null; // 'libres' | 'new' | 'stop' | 'reactivate' | 'distribution' | 'ignore'
  let buffer = [];

  function flushBuffer() {
    if (!buffer.length || !mode || mode === 'ignore') {
      buffer = [];
      return;
    }
    if (mode === 'libres') {
      buffer
        .map((l) => l.trim())
        .filter((l) => l.length > 2 && !/^aucun/i.test(l) && !/^tourn[ée]e\s*:/i.test(l))
        .forEach((l) => out.messagesLibres.push(l));
    } else if (mode === 'distribution') {
      const dist = parseDistributionSurListe_(buffer);
      out.mondeEntries.push(...dist.mondeEntries);
      out.mairieErCount += dist.mairieErCount;
    } else {
      const records = parseSubscriberBlocks_(buffer);
      if (mode === 'new') out.newSubs.push(...records);
      else if (mode === 'stop') out.stops.push(...records);
      else if (mode === 'reactivate') out.reactivations.push(...records);
    }
    buffer = [];
  }

  lines.forEach((rawLine) => {
    const line = rawLine.trim();
    if (/^Messages libres\b/i.test(line)) {
      flushBuffer();
      mode = 'libres';
      return;
    }
    if (/^Messages du jour\b/i.test(line)) {
      flushBuffer();
      if (/Distribution sur liste/i.test(line)) {
        out.hasDistributionSection = true;
        mode = 'distribution';
      } else if (/NOUVEL ABONNEMENT/i.test(line)) {
        mode = 'new';
      } else if (/NE PLUS SERVIR|Fin de l['’]abonnement|D[ée]but de suspension/i.test(line)) {
        mode = 'stop';
      } else if (/A RELIVRER/i.test(line)) {
        mode = 'reactivate';
      } else {
        mode = 'ignore';
      }
      return;
    }
    if (mode && mode !== 'ignore') {
      buffer.push(rawLine);
    }
  });
  flushBuffer();
  return out;
}

/**
 * Parses 2-line entries inside "Messages du jour Distribution sur liste":
 *   Line 1: M BIDET ROLAND 31 RUE DE LA PREFECTURE 25000 BESANCON
 *   Line 2: LE MONDE / LE MONDE 1 EX MMJVSD (0717658)
 * Also counts L'EST REPUBLICAIN entries (used for BESANCON MAIRIE LISTE).
 */
function parseDistributionSurListe_(lines) {
  const mondeEntries = [];
  let mairieErCount = 0;
  const cleanLines = lines.map((l) => String(l || '').trim()).filter(Boolean);

  for (let i = 0; i < cleanLines.length; i++) {
    const line = cleanLines[i];

    // Count L'EST REPUBLICAIN entries (sum of <QTY> EX, default 1)
    if (/^L['’]EST REPUBLICAIN\b/i.test(line)) {
      const qtyMatch = line.match(/(\d+)\s+EX\b/i);
      mairieErCount += qtyMatch ? Number(qtyMatch[1]) || 1 : 1;
      continue;
    }

    // Parse LE MONDE 2-line entries
    if (/^LE MONDE\b/i.test(line)) {
      const prevLine = i > 0 ? cleanLines[i - 1] : '';
      const qtyMatch = line.match(/(\d+)\s+EX\b/i);
      const daysMatch = line.match(/\bEX\s+([LMMJVSD]{1,7})\b/i);
      const idMatch = line.match(/\((\d+)\)\s*$/);

      const parsedAddr = parseInlineSubscriberLine_(prevLine);
      mondeEntries.push({
        id: idMatch ? idMatch[1] : '',
        name: parsedAddr.name,
        number: parsedAddr.number,
        street: parsedAddr.street,
        qty: qtyMatch ? Number(qtyMatch[1]) || 1 : 1,
        days: daysMatch ? daysMatch[1].toUpperCase() : 'MMJVSD',
        raw: prevLine + '\n' + line,
      });
    }
  }

  return { mondeEntries, mairieErCount };
}

function parseInlineSubscriberLine_(line) {
  const withoutCity = String(line || '')
    .replace(/\s+\d{5}\s+BESANCON(?:\s+CEDEX)?\s*$/i, '')
    .trim();

  const m = withoutCity.match(
    /^(.+?)\s+(\d+(?:\s+[A-Z])?)\s+((?:GRANDE\s+RUE|RUE|PLACE|AVENUE|AV\.?|BOULEVARD|BD\.?|IMPASSE|SQUARE|QUAI|COURS|CHEMIN|PASSAGE|FAUBOURG)\b.*)$/i
  );
  if (m) {
    return {
      name: m[1].trim(),
      number: m[2].trim(),
      street: m[3].trim(),
    };
  }
  return { name: withoutCity, number: '', street: '' };
}

function syncLeMondeFromDistribution_(ss, mondeEntries) {
  const sheet = ss.getSheetByName(CONFIG.SHEETS.CLIENTS);
  if (!sheet || sheet.getLastRow() < 2) {
    return { updated: 0, cleared: 0, added: 0 };
  }

  const lastCol = sheet.getLastColumn();
  const headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0].map((h) => String(h).trim());
  const idIdx = headers.indexOf('id');
  const streetIdx = headers.indexOf('street');
  const numIdx = headers.indexOf('number');
  const nameIdx = headers.indexOf('name');
  const mondeIdx = headers.indexOf('monde_qty');
  const mondeDaysIdx = headers.indexOf('monde_days');
  const statusIdx = headers.indexOf('status');

  if (mondeIdx === -1) return { updated: 0, cleared: 0, added: 0 };

  const data = sheet.getRange(2, 1, sheet.getLastRow() - 1, lastCol).getValues();
  const matchedRows = {}; // rowNum -> qty
  const matchedDays = {};
  const unmatched = [];

  mondeEntries.forEach((entry) => {
    const entryNameKey = normalizeKey_(entry.name).replace(/^(m|mme|mle|mr)\s+/, '');
    const entryAddrKey = normalizeKey_(entry.number + ' ' + entry.street);
    let foundRow = -1;

    // Pass 1: exact subscriber ID match
    if (entry.id) {
      for (let i = 0; i < data.length; i++) {
        if (String(data[i][idIdx] || '').trim() === entry.id) {
          foundRow = i + 2;
          break;
        }
      }
    }

    // Pass 2: normalized address + name token match
    if (foundRow === -1 && entryAddrKey) {
      const nameTokens = entryNameKey.split(' ').filter((tok) => tok.length >= 4);
      for (let i = 0; i < data.length; i++) {
        const rowAddrKey = normalizeKey_(String(data[i][numIdx] || '') + ' ' + String(data[i][streetIdx] || ''));
        const rowNameKey = normalizeKey_(data[i][nameIdx]).replace(/^(m|mme|mle|mr)\s+/, '');
        if (rowAddrKey && rowAddrKey === entryAddrKey) {
          if (
            !nameTokens.length ||
            nameTokens.some((tok) => rowNameKey.indexOf(tok) !== -1) ||
            (rowNameKey && entryNameKey.indexOf(rowNameKey) !== -1)
          ) {
            foundRow = i + 2;
            break;
          }
        }
      }
    }

    if (foundRow !== -1) {
      matchedRows[foundRow] = (matchedRows[foundRow] || 0) + entry.qty;
      if (entry.days) matchedDays[foundRow] = entry.days;
    } else {
      unmatched.push(entry);
    }
  });

  let updated = 0;
  let cleared = 0;

  // Update monde_qty ONLY (never touch er_qty, magazines, status, or row tint)
  for (let i = 0; i < data.length; i++) {
    const rowNum = i + 2;
    const currentMonde = Number(data[i][mondeIdx]) || 0;
    const isStopped = statusIdx !== -1 && normalizeStatus_(data[i][statusIdx]) === 'Stopped';

    if (matchedRows[rowNum] !== undefined) {
      const nextQty = matchedRows[rowNum];
      if (currentMonde !== nextQty) {
        sheet.getRange(rowNum, mondeIdx + 1).setValue(nextQty);
      }
      if (mondeDaysIdx !== -1 && matchedDays[rowNum]) {
        const curMondeDays = String(data[i][mondeDaysIdx] || '').trim();
        if (!curMondeDays) {
          sheet.getRange(rowNum, mondeDaysIdx + 1).setValue(matchedDays[rowNum]);
        }
      }
      updated++;
    } else if (currentMonde > 0 && !isStopped) {
      sheet.getRange(rowNum, mondeIdx + 1).setValue(0);
      cleared++;
    }
  }

  // Append any brand-new LE MONDE subscriber with status = New
  let added = 0;
  unmatched.forEach((entry) => {
    const rowObj = {
      id: entry.id || 'monde_' + new Date().getTime(),
      order: 0,
      street: entry.street,
      number: entry.number,
      name: entry.name,
      er_qty: 0,
      er_edition: '',
      monde_qty: entry.qty,
      magazines: '',
      mag_day: '',
      days: entry.days || 'MMJVSD',
      monde_days: entry.days || 'MMJVSD',
      door_code: '',
      note: 'From email (Le Monde)',
      status: 'New',
      email_alert: '',
    };
    sheet.appendRow(headers.map((h) => (rowObj[h] !== undefined ? rowObj[h] : '')));
    added++;
  });

  return { updated, cleared, added };
}

/**
 * Parses one or more subscriber blocks inside a Messages du jour section.
 * Real format:
 *   VILLE DE BESANCON
 *   DIR PATRIMOINE HISTORIQUE
 *   2 PLACE GRANVELLE
 *   25000 BESANCON
 *   L'EST REPUBLICAIN / BESANCON (25A)
 *   nombre d'exemplaire 1 Jours de livraison : LMMJVSD (0951612)
 */
function parseSubscriberBlocks_(lines) {
  const records = [];
  let current = [];

  lines.forEach((raw) => {
    const line = raw.trim();
    if (!line) return;
    current.push(line);

    const footerMatch = line.match(
      /nombre d['’]exemplaire\s+(\d+)\s+Jours de livraison\s*:\s*([LMMJVSD]+)\s*\((\d+)\)/i
    );
    if (footerMatch) {
      const qty = Number(footerMatch[1]) || 1;
      const days = footerMatch[2].toUpperCase();
      const id = footerMatch[3];

      const bodyLines = current.slice(0, -1);
      const pubLine = bodyLines.length ? bodyLines[bodyLines.length - 1] : '';
      const beforePub = bodyLines.slice(0, -1);

      // Remove postal code / city line (e.g. "25000 BESANCON")
      const withoutCity = beforePub.filter((l) => !/^\d{5}\s+BESANCON/i.test(l));

      // Address is the last remaining line (e.g. "2 PLACE GRANVELLE", "10 RUE FRERES MERCIER")
      const addrLine = withoutCity.length ? withoutCity[withoutCity.length - 1] : '';
      const nameLines = withoutCity.slice(0, -1);

      const addrMatch = addrLine.match(/^(\d+(?:\s?[A-Z])?)\s+(.+)$/i);
      const number = addrMatch ? addrMatch[1].trim() : '';
      const street = addrMatch ? addrMatch[2].trim() : addrLine;
      const name = nameLines.join(' - ').trim() || addrLine;

      const isMonde = /LE MONDE/i.test(pubLine);

      records.push({
        id,
        name,
        number,
        street,
        er_qty: isMonde ? 0 : qty,
        monde_qty: isMonde ? qty : 0,
        days,
        pubLine,
        raw: current.join('\n'),
        note: 'From email',
      });
      current = [];
    }
  });

  return records;
}

function findClientRowIndex_(sheet, target) {
  if (!sheet || sheet.getLastRow() < 2) return -1;

  const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
  const idIdx = headers.indexOf('id');
  const streetIdx = headers.indexOf('street');
  const numIdx = headers.indexOf('number');
  const nameIdx = headers.indexOf('name');

  const data = sheet.getRange(2, 1, sheet.getLastRow() - 1, sheet.getLastColumn()).getValues();
  const targetNameKey = normalizeKey_(target.name).replace(/^(m|mme|mle|mr)\s+/, '');
  const targetAddrKey = normalizeKey_(String(target.number || '') + ' ' + String(target.street || ''));

  for (let i = 0; i < data.length; i++) {
    const rowId = String(data[i][idIdx] || '').trim();
    const rowNameKey = normalizeKey_(data[i][nameIdx]).replace(/^(m|mme|mle|mr)\s+/, '');
    const rowAddrKey = normalizeKey_(String(data[i][numIdx] || '') + ' ' + String(data[i][streetIdx] || ''));

    if (target.id && rowId && rowId === target.id) return i + 2;
    if (targetAddrKey && rowAddrKey && targetAddrKey === rowAddrKey && rowNameKey && targetNameKey) {
      if (targetNameKey.indexOf(rowNameKey) !== -1 || rowNameKey.indexOf(targetNameKey) !== -1) {
        return i + 2;
      }
    }
    if (targetNameKey && rowNameKey && targetNameKey === rowNameKey) return i + 2;
  }
  return -1;
}

function markClientStopped_(ss, stop) {
  const sheet = ss.getSheetByName(CONFIG.SHEETS.CLIENTS);
  const rowNum = findClientRowIndex_(sheet, stop);
  if (rowNum === -1) return false;

  const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
  const statusIdx = headers.indexOf('status');
  sheet.getRange(rowNum, statusIdx + 1).setValue('Stopped');
  sheet.getRange(rowNum, 1, 1, sheet.getLastColumn()).setBackground(CONFIG.STOPPED_ROW_COLOR);
  return true;
}

function reactivateClient_(ss, sub) {
  const sheet = ss.getSheetByName(CONFIG.SHEETS.CLIENTS);
  const rowNum = findClientRowIndex_(sheet, sub);
  if (rowNum === -1) return false;

  const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
  const statusIdx = headers.indexOf('status');
  sheet.getRange(rowNum, statusIdx + 1).setValue('Active');
  sheet.getRange(rowNum, 1, 1, sheet.getLastColumn()).setBackground(null);
  return true;
}

function appendNewClient_(ss, sub) {
  const sheet = ss.getSheetByName(CONFIG.SHEETS.CLIENTS);
  if (!sheet) return false;

  // Avoid duplicate active/new subscriber IDs
  const existing = readRecords_(sheet);
  if (
    sub.id &&
    existing.some((r) => String(r.id).trim() === String(sub.id).trim() && normalizeStatus_(r.status) !== 'Stopped')
  ) {
    return false;
  }

  sheet.appendRow([
    sub.id,
    0, // order = 0 until dragged into position
    sub.street,
    sub.number,
    sub.name,
    sub.er_qty,
    '',
    sub.monde_qty,
    '',
    '',
    sub.days,
    '',
    sub.note,
    'New',
    '',
  ]);
  return true;
}

function escapeRegex_(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function sendNtfyAlert_(title, message, priority) {
  const topic = String(CONFIG.NTFY_TOPIC || '').trim();
  if (!topic || topic.indexOf('REPLACE_WITH') === 0) {
    return;
  }

  UrlFetchApp.fetch('https://ntfy.sh/' + encodeURIComponent(topic), {
    method: 'post',
    contentType: 'text/plain; charset=utf-8',
    payload: message,
    headers: {
      Title: title,
      Priority: priority || 'high',
      Tags: 'newspaper',
    },
    muteHttpExceptions: true,
  });
}

/* ============================================================================
 * 4. INTERNAL UTILITIES
 * ========================================================================== */

function ensureCurrentWeekMagStatus_(ss) {
  const sheet = ss.getSheetByName(CONFIG.SHEETS.MAG_STATUS);
  if (!sheet) return;

  const weekStart = getMondayIso_(new Date());
  const records = readRecords_(sheet);
  const batches = ['Monday Magazines', 'Thursday Magazines'];

  batches.forEach((batch) => {
    const exists = records.some(
      (r) => formatDateValue_(r.week_start) === weekStart && String(r.batch || '').trim() === batch
    );
    if (!exists) {
      sheet.appendRow([weekStart, batch, 'Pending', '', '']);
    }
  });
}

function readRecords_(sheet) {
  if (!sheet) return [];
  const lastRow = sheet.getLastRow();
  const lastCol = sheet.getLastColumn();
  if (lastRow < 2 || lastCol < 1) return [];

  const values = sheet.getRange(1, 1, lastRow, lastCol).getValues();
  const headers = values[0].map((h) => String(h).trim());
  const out = [];

  for (let r = 1; r < values.length; r++) {
    const row = values[r];
    if (row.every((v) => String(v).trim() === '')) continue;
    const obj = {};
    for (let c = 0; c < headers.length; c++) {
      if (headers[c]) obj[headers[c]] = row[c];
    }
    out.push(obj);
  }
  return out;
}

function jsonResponse_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function nowIso_() {
  return Utilities.formatDate(new Date(), CONFIG.TIMEZONE, "yyyy-MM-dd'T'HH:mm:ssXXX");
}

function todayIso_() {
  return Utilities.formatDate(new Date(), CONFIG.TIMEZONE, 'yyyy-MM-dd');
}

function todayShortDay_() {
  const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const dayNum = Number(Utilities.formatDate(new Date(), CONFIG.TIMEZONE, 'u')); // 1=Mon..7=Sun
  return days[dayNum % 7];
}

function getMondayIso_(date) {
  const d = new Date(date.getTime());
  const day = d.getDay(); // 0=Sun..6=Sat
  const diff = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + diff);
  return Utilities.formatDate(d, CONFIG.TIMEZONE, 'yyyy-MM-dd');
}

function formatDateValue_(val) {
  if (!val) return '';
  if (val instanceof Date) {
    return Utilities.formatDate(val, CONFIG.TIMEZONE, 'yyyy-MM-dd');
  }
  return String(val).trim();
}

function normalizeStatus_(val) {
  const s = String(val || '').trim().toLowerCase();
  if (s === 'stopped') return 'Stopped';
  if (s === 'new') return 'New';
  return 'Active';
}

function toBoolean_(val) {
  if (typeof val === 'boolean') return val;
  return String(val || '').trim().toLowerCase() === 'true';
}

function normalizeKey_(str) {
  return String(str || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function stripHtml_(html) {
  return String(html || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&');
}