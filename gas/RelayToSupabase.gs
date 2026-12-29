/**
 * Tournée Boucle — Phase 2 Gmail Relay -> Supabase REST API
 * ---------------------------------------------------------
 * Runs in the relay Gmail account (e.g. jack.thomson2801@gmail.com).
 *
 * Setup (Apps Script -> Project Settings -> Script Properties):
 *   SUPABASE_URL              = https://YOUR_PROJECT_REF.supabase.co
 *   SUPABASE_SERVICE_ROLE_KEY = sb_secret_... (or service_role JWT — NEVER commit!)
 *
 * Routing:
 *   1. Matches `+slug` in the To / Delivered-To header against `routes.inbound_slug`
 *   2. Falls back to matching `Tournée : <CODE>` in the email body against `routes.depot_tour_codes`
 *
 * Safely ignores Gmail auto-forwarding verification emails without errors.
 */

const RELAY_CONFIG = {
  TIMEZONE: 'Europe/Paris',
  SEARCH_QUERY: 'is:unread',
  MAX_THREADS: 25,
};

function installRelayTrigger() {
  ScriptApp.getProjectTriggers().forEach((t) => {
    if (t.getHandlerFunction() === 'processInboundRelayEmails') {
      ScriptApp.deleteTrigger(t);
    }
  });
  ScriptApp.newTrigger('processInboundRelayEmails').timeBased().everyMinutes(15).create();
  Logger.log('Installed 15-minute trigger for processInboundRelayEmails.');
}

function getSupabaseCreds_() {
  const props = PropertiesService.getScriptProperties();
  const url = String(props.getProperty('SUPABASE_URL') || '').replace(/\/+$/, '');
  const key = String(props.getProperty('SUPABASE_SERVICE_ROLE_KEY') || '').trim();
  if (!url || !key) {
    throw new Error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in Script Properties.');
  }
  return { url, key };
}

function sbRequest_(method, path, payload) {
  const { url, key } = getSupabaseCreds_();
  const opts = {
    method: method,
    headers: {
      apikey: key,
      Authorization: 'Bearer ' + key,
      'Content-Type': 'application/json',
      Prefer: 'return=representation',
    },
    muteHttpExceptions: true,
  };
  if (payload !== undefined) {
    opts.payload = JSON.stringify(payload);
  }
  const res = UrlFetchApp.fetch(url + '/rest/v1/' + path, opts);
  const code = res.getResponseCode();
  const text = res.getContentText() || '';
  if (code < 200 || code >= 300) {
    throw new Error('Supabase ' + method + ' ' + path + ' failed (' + code + '): ' + text);
  }
  return text ? JSON.parse(text) : null;
}

function isGmailForwardingVerification_(msg) {
  const from = String(msg.getFrom() || '').toLowerCase();
  const subj = String(msg.getSubject() || '').toLowerCase();
  if (
    from.indexOf('forwarding-noreply@google.com') !== -1 ||
    subj.indexOf('gmail forwarding confirmation') !== -1 ||
    subj.indexOf('confirmation de transfert gmail') !== -1
  ) {
    return true;
  }
  return false;
}

function extractPlusSlug_(msg) {
  const toHeader = String(msg.getTo() || '') + ' ' + String(msg.getCc() || '');
  const m = toHeader.match(/\+([a-z0-9._-]+)@/i);
  return m ? m[1].toLowerCase() : null;
}

function processInboundRelayEmails() {
  const threads = GmailApp.search(RELAY_CONFIG.SEARCH_QUERY, 0, RELAY_CONFIG.MAX_THREADS);
  if (!threads.length) return;

  const routes = sbRequest_('get', 'routes?select=*') || [];
  if (!routes.length) {
    Logger.log('No routes found in Supabase.');
    return;
  }

  threads.forEach((thread) => {
    const messages = thread.getMessages();
    let handledAny = false;

    messages.forEach((msg) => {
      if (!msg.isUnread()) return;

      // Safely ignore Gmail forwarding verification emails (leave unread so owner can confirm)
      if (isGmailForwardingVerification_(msg)) {
        Logger.log('Ignoring Gmail forwarding confirmation email: ' + msg.getSubject());
        return;
      }

      const subject = String(msg.getSubject() || '');
      const bodyText = msg.getPlainBody() || stripHtml_(msg.getBody());
      const msgDate = Utilities.formatDate(msg.getDate(), RELAY_CONFIG.TIMEZONE, 'yyyy-MM-dd');

      if (!/message\s+coiffe/i.test(subject) && !/tourn[ée]e\s*:/i.test(bodyText)) {
        Logger.log('Skipping non-depot email: ' + subject);
        return;
      }

      const slug = extractPlusSlug_(msg);
      let targetRoute = null;

      // 1. Match by +alias slug
      if (slug) {
        targetRoute = routes.find((r) => String(r.inbound_slug || '').toLowerCase() === slug) || null;
      }

      // 2. Fallback: match by Tournée : header against route.depot_tour_codes
      if (!targetRoute) {
        const upperBody = bodyText.toUpperCase();
        targetRoute =
          routes.find((r) => {
            const codes = Array.isArray(r.depot_tour_codes) ? r.depot_tour_codes : [];
            return codes.some((code) => code && upperBody.indexOf(String(code).toUpperCase()) !== -1);
          }) || null;
      }

      if (!targetRoute) {
        Logger.log('No matching route for email: ' + subject + ' (slug=' + slug + ')');
        return;
      }

      const summary = processDepotEmailForRoute_(targetRoute, bodyText, msgDate);
      Logger.log('Processed route ' + targetRoute.name + ': ' + JSON.stringify(summary));
      msg.markRead();
      handledAny = true;
    });

    if (handledAny) {
      thread.markRead();
    }
  });
}

function processDepotEmailForRoute_(route, rawText, dateStr) {
  const text = stripAutoLinks_(rawText);
  const tours =
    Array.isArray(route.depot_tour_codes) && route.depot_tour_codes.length
      ? route.depot_tour_codes
      : ['BESANCON CENTRE - BOUCLE', 'BESANCON BATTANT', 'BESANCON MAIRIE LISTE'];

  const existingClients = sbRequest_('get', 'clients?route_id=eq.' + encodeURIComponent(route.id) + '&select=*') || [];
  const existingMsgs =
    sbRequest_(
      'get',
      'messages?route_id=eq.' + encodeURIComponent(route.id) + '&msg_date=eq.' + encodeURIComponent(dateStr) + '&select=text_fr'
    ) || [];
  const tourSections = splitByTours_(text, tours);

  const seenFree = {};
  existingMsgs.forEach((m) => {
    const k = normalizeKey_(m.text_fr);
    if (k) seenFree[k] = true;
  });
  const allMonde = [];
  let hasDist = false;
  let hasMairie = false;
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
    const sec = parseTourSections_(content);
    if (sec.hasDistributionSection) {
      hasDist = true;
      if (sec.mondeEntries.length) allMonde.push(...sec.mondeEntries);
      if (/MAIRIE\s+LISTE/i.test(tour)) {
        hasMairie = true;
        mairieCount += sec.mairieErCount;
      }
    }

    // 1. Messages libres (deduplicated + translated FR -> EN)
    sec.messagesLibres.forEach((frLine) => {
      const k = normalizeKey_(frLine);
      if (!k || seenFree[k]) return;
      seenFree[k] = true;
      let enLine = frLine;
      try {
        enLine = LanguageApp.translate(frLine, 'fr', 'en');
      } catch (e) {
        Logger.log('Translate failed: ' + e);
      }
      sbRequest_('post', 'messages', {
        route_id: route.id,
        msg_date: dateStr,
        tour: tour,
        text_fr: frLine,
        text_en: enLine,
        pinned: true,
        type: 'info',
      });
      summary.messagesLibres++;
    });

    // 2. Stops -> status = 'stopped' (soft-delete, keep row)
    sec.stops.forEach((stop) => {
      const found = matchClient_(existingClients, stop);
      if (found) {
        sbRequest_('patch', 'clients?id=eq.' + encodeURIComponent(found.id), { status: 'stopped' });
        found.status = 'stopped';
        summary.stops++;
      }
    });

    // 3. Reactivations -> status = 'active' (or insert 'new' if missing)
    sec.reactivations.forEach((sub) => {
      const found = matchClient_(existingClients, sub);
      if (found) {
        sbRequest_('patch', 'clients?id=eq.' + encodeURIComponent(found.id), { status: 'active' });
        found.status = 'active';
        summary.reactivated++;
      } else {
        insertNewClient_(route.id, sub, existingClients);
        summary.newSubs++;
      }
    });

    // 4. New subscriptions -> insert 'new'
    sec.newSubs.forEach((sub) => {
      if (insertNewClient_(route.id, sub, existingClients)) {
        summary.newSubs++;
      }
    });
  });

  // 5. Daily LE MONDE sync (with safety guard if no Distribution sur liste section)
  if (hasDist) {
    const matchedQty = {};
    const matchedDays = {};
    const matchedSubIds = {};
    const unmatched = [];

    allMonde.forEach((entry) => {
      const found = matchClient_(existingClients, entry);
      if (found) {
        matchedQty[found.id] = (matchedQty[found.id] || 0) + entry.qty;
        if (entry.days) matchedDays[found.id] = entry.days;
        if (entry.subscriber_id && !found.subscriber_id) matchedSubIds[found.id] = entry.subscriber_id;
      } else {
        unmatched.push(entry);
      }
    });

    existingClients.forEach((c) => {
      if (matchedQty[c.id] !== undefined) {
        const patch = { monde_qty: matchedQty[c.id] };
        if (!c.monde_days && matchedDays[c.id]) patch.monde_days = matchedDays[c.id];
        if (!c.subscriber_id && matchedSubIds[c.id]) patch.subscriber_id = matchedSubIds[c.id];
        sbRequest_('patch', 'clients?id=eq.' + encodeURIComponent(c.id), patch);
        summary.mondeUpdated++;
      } else if (Number(c.monde_qty) > 0 && c.status !== 'stopped') {
        sbRequest_('patch', 'clients?id=eq.' + encodeURIComponent(c.id), { monde_qty: 0 });
        summary.mondeCleared++;
      }
    });

    unmatched.forEach((entry) => {
      sbRequest_('post', 'clients', {
        route_id: route.id,
        sort_order: 0,
        street: entry.street,
        number: entry.number,
        building_key: makeBuildingKey_(entry.street, entry.number),
        name: entry.name,
        subscriber_id: entry.subscriber_id || null,
        er_qty: 0,
        monde_qty: entry.qty,
        days: entry.days || 'MMJVSD',
        monde_days: entry.days || 'MMJVSD',
        note: 'From email (Le Monde)',
        status: 'new',
      });
      summary.mondeAdded++;
    });
  }

  // 6. Mairie count
  if (hasMairie) {
    summary.mairieCount = mairieCount;
    const baseline = Number(route.mairie_baseline) || 18;
    sbRequest_('patch', 'routes?id=eq.' + encodeURIComponent(route.id), { mairie_count: mairieCount });
    if (mairieCount !== baseline) {
      sbRequest_('post', 'messages', {
        route_id: route.id,
        msg_date: dateStr,
        tour: 'BESANCON MAIRIE LISTE',
        text_en: 'Mairie: ' + mairieCount + ' instead of ' + baseline,
        text_fr: 'Mairie : ' + mairieCount + ' au lieu de ' + baseline,
        pinned: true,
        type: 'mairie',
      });
    }
  }

  return summary;
}

function insertNewClient_(routeId, sub, existingClients) {
  if (
    sub.subscriber_id &&
    existingClients.some((c) => String(c.subscriber_id || '') === String(sub.subscriber_id) && c.status !== 'stopped')
  ) {
    return false;
  }
  const inserted = sbRequest_('post', 'clients', {
    route_id: routeId,
    sort_order: 0,
    street: sub.street,
    number: sub.number,
    building_key: makeBuildingKey_(sub.street, sub.number),
    name: sub.name,
    subscriber_id: sub.subscriber_id || null,
    er_qty: sub.er_qty,
    monde_qty: sub.monde_qty,
    days: sub.days || 'LMMJVSD',
    note: sub.note || 'From email',
    status: 'new',
  });
  if (Array.isArray(inserted) && inserted[0]) existingClients.push(inserted[0]);
  return true;
}

function matchClient_(clients, target) {
  if (target.subscriber_id) {
    const byId = clients.find((c) => c.subscriber_id && String(c.subscriber_id) === String(target.subscriber_id));
    if (byId) return byId;
  }
  const tName = normalizeKey_(target.name).replace(/^(m|mme|mle|mr)\s+/, '');
  const tAddr = normalizeKey_(String(target.number || '') + ' ' + String(target.street || ''));
  if (tAddr) {
    const tokens = tName.split(' ').filter((tok) => tok.length >= 4);
    const byAddr = clients.find((c) => {
      const cAddr = normalizeKey_(String(c.number || '') + ' ' + String(c.street || ''));
      const cName = normalizeKey_(c.name).replace(/^(m|mme|mle|mr)\s+/, '');
      if (cAddr !== tAddr) return false;
      return !tokens.length || tokens.some((tok) => cName.indexOf(tok) !== -1) || (cName && tName.indexOf(cName) !== -1);
    });
    if (byAddr) return byAddr;
  }
  if (tName) {
    return clients.find((c) => normalizeKey_(c.name).replace(/^(m|mme|mle|mr)\s+/, '') === tName) || null;
  }
  return null;
}

/* ============================================================================
 * PARSING HELPERS (exact port from Phase 1 gas/Code.gs)
 * ========================================================================== */
function splitByTours_(text, tours) {
  const matches = [];
  tours.forEach((tour) => {
    const regex = new RegExp('Tourn[ée]e\\s*:\\s*' + escapeRegex_(tour), 'i');
    const m = regex.exec(text);
    if (m) matches.push({ tour: tour, idx: m.index + m[0].length });
    else {
      const idx = text.toUpperCase().indexOf(String(tour).toUpperCase());
      if (idx !== -1) matches.push({ tour: tour, idx: idx + String(tour).length });
    }
  });
  if (!matches.length) return [{ tour: tours[0], content: text }];
  matches.sort((a, b) => a.idx - b.idx);
  return matches.map((m, i) => ({
    tour: m.tour,
    content: text.slice(m.idx, i + 1 < matches.length ? matches[i + 1].idx : text.length),
  }));
}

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
  let mode = null;
  let buffer = [];

  function flush() {
    if (!buffer.length || !mode || mode === 'ignore') {
      buffer = [];
      return;
    }
    if (mode === 'libres') {
      // Group consecutive non-empty lines into one message block; split only on blank lines
      const blocks = buffer
        .join('\n')
        .split(/\n\s*\n+/)
        .map((blk) =>
          blk
            .split('\n')
            .map((l) => l.trim())
            .filter((l) => l.length > 0 && !/^aucun/i.test(l) && !/^tourn[ée]e\s*:/i.test(l))
            .join(' ')
            .replace(/\s{2,}/g, ' ')
            .trim()
        )
        .filter((b) => b.length > 2);
      blocks.forEach((b) => out.messagesLibres.push(b));
    } else if (mode === 'distribution') {
      const dist = parseDistributionSurListe_(buffer);
      out.mondeEntries.push(...dist.mondeEntries);
      out.mairieErCount += dist.mairieErCount;
    } else {
      const recs = parseSubscriberBlocks_(buffer);
      if (mode === 'new') out.newSubs.push(...recs);
      else if (mode === 'stop') out.stops.push(...recs);
      else if (mode === 'reactivate') out.reactivations.push(...recs);
    }
    buffer = [];
  }

  lines.forEach((raw) => {
    const line = raw.trim();
    if (/^Messages libres\b/i.test(line)) {
      flush();
      mode = 'libres';
      return;
    }
    if (/^Messages du jour\b/i.test(line)) {
      flush();
      if (/Distribution sur liste/i.test(line)) {
        out.hasDistributionSection = true;
        mode = 'distribution';
      } else if (/NOUVEL ABONNEMENT/i.test(line)) mode = 'new';
      else if (/NE PLUS SERVIR|Fin de l['’]abonnement|D[ée]but de suspension/i.test(line)) mode = 'stop';
      else if (/A RELIVRER/i.test(line)) mode = 'reactivate';
      else mode = 'ignore';
      return;
    }
    if (mode && mode !== 'ignore') buffer.push(raw);
  });
  flush();
  return out;
}

function parseDistributionSurListe_(lines) {
  const mondeEntries = [];
  let mairieErCount = 0;
  const clean = lines.map((l) => String(l || '').trim()).filter(Boolean);
  for (let i = 0; i < clean.length; i++) {
    const line = clean[i];
    if (/^L['’]EST REPUBLICAIN\b/i.test(line)) {
      const qm = line.match(/(\d+)\s+EX\b/i);
      mairieErCount += qm ? Number(qm[1]) || 1 : 1;
      continue;
    }
    if (/^LE MONDE\b/i.test(line)) {
      let prevIdx = i - 1;
      while (prevIdx >= 0 && /^\d{5}\s+BESANCON(?:\s+CEDEX)?$/i.test(clean[prevIdx])) {
        prevIdx--;
      }
      const prev = prevIdx >= 0 ? clean[prevIdx] : '';
      const qm = line.match(/(\d+)\s+EX\b/i);
      const dm = line.match(/\bEX\s+([LMMJVSD]{1,7})\b/i);
      const im = line.match(/\((\d+)\)\s*$/);
      const addr = parseInlineSubscriberLine_(prev);
      mondeEntries.push({
        subscriber_id: im ? im[1] : null,
        name: addr.name,
        number: addr.number,
        street: addr.street,
        qty: qm ? Number(qm[1]) || 1 : 1,
        days: dm ? dm[1].toUpperCase() : 'MMJVSD',
      });
    }
  }
  return { mondeEntries: mondeEntries, mairieErCount: mairieErCount };
}

function parseInlineSubscriberLine_(line) {
  const withoutCity = String(line || '').replace(/\s+\d{5}\s+BESANCON(?:\s+CEDEX)?\s*$/i, '').trim();
  const m = withoutCity.match(
    /^(.+?)\s+(\d+(?:\s+[A-Z])?)\s+((?:GRANDE\s+RUE|RUE|PLACE|AVENUE|AV\.?|BOULEVARD|BD\.?|IMPASSE|SQUARE|QUAI|COURS|CHEMIN|PASSAGE|FAUBOURG)\b.*)$/i
  );
  if (m) return { name: m[1].trim(), number: m[2].trim(), street: m[3].trim() };
  return { name: withoutCity, number: '', street: '' };
}

function parseSubscriberBlocks_(lines) {
  const records = [];
  let current = [];
  lines.forEach((raw) => {
    const line = raw.trim();
    if (!line) return;
    current.push(line);
    const fm = line.match(/nombre d['’]exemplaire\s+(\d+)\s+Jours de livraison\s*:\s*([LMMJVSD]+)\s*\((\d+)\)/i);
    if (fm) {
      const qty = Number(fm[1]) || 1;
      const days = fm[2].toUpperCase();
      const subscriber_id = fm[3];
      const bodyLines = current.slice(0, -1);
      const pubLine = bodyLines.length ? bodyLines[bodyLines.length - 1] : '';
      const beforePub = bodyLines.slice(0, -1);
      const withoutCity = beforePub.filter((l) => !/^\d{5}\s+BESANCON/i.test(l));
      const addrLine = withoutCity.length ? withoutCity[withoutCity.length - 1] : '';
      const nameLines = withoutCity.slice(0, -1);
      const am = addrLine.match(/^(\d+(?:\s?[A-Z])?)\s+(.+)$/i);
      const isMonde = /LE MONDE/i.test(pubLine);
      records.push({
        subscriber_id: subscriber_id,
        name: nameLines.join(' - ').trim() || addrLine,
        number: am ? am[1].trim() : '',
        street: am ? am[2].trim() : addrLine,
        er_qty: isMonde ? 0 : qty,
        monde_qty: isMonde ? qty : 0,
        days: days,
        note: 'From email',
      });
      current = [];
    }
  });
  return records;
}

function makeBuildingKey_(street, number) {
  return normalizeKey_(street) + '|' + normalizeKey_(number).replace(/\s+/g, '');
}

function normalizeKey_(str) {
  return String(str || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function escapeRegex_(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function stripAutoLinks_(rawText) {
  return String(rawText || '')
    .replace(/\r\n/g, '\n')
    .replace(/<(?:https?:\/\/|mailto:)[^>]*>/gi, '')
    .split('\n')
    .map((line) => {
      const cleaned = line.replace(/[ \t]{2,}/g, ' ').trim();
      if (/^(?:https?:\/\/\S+|mailto:\S+)$/i.test(cleaned)) return '';
      return cleaned;
    })
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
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
