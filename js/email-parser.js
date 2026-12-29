// Client-side "Message coiffe" Email Parser (writes directly to Supabase for Paste-Email Importer)
import { sb, makeBuildingKey, normalizeStr, todayIso } from './db.js';

function escapeRegex(str) { return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
function normalizeKey(str) { return normalizeStr(str).replace(/[^a-z0-9]+/g, ' ').trim(); }

function splitByTours(text, tours) {
  const tourList = Array.isArray(tours) && tours.length ? tours : ['BESANCON CENTRE - BOUCLE', 'BESANCON BATTANT', 'BESANCON MAIRIE LISTE'];
  const matches = [];
  tourList.forEach((tour) => {
    const m = new RegExp('Tourn[ée]e\\s*:\\s*' + escapeRegex(tour), 'i').exec(text);
    if (m) matches.push({ tour, idx: m.index + m[0].length });
    else {
      const idx = text.toUpperCase().indexOf(tour.toUpperCase());
      if (idx !== -1) matches.push({ tour, idx: idx + tour.length });
    }
  });
  if (!matches.length) return [{ tour: tourList[0], content: text }];
  matches.sort((a, b) => a.idx - b.idx);
  return matches.map((m, i) => ({ tour: m.tour, content: text.slice(m.idx, i + 1 < matches.length ? matches[i + 1].idx : text.length) }));
}

function parseInlineSubscriberLine(line) {
  const withoutCity = String(line || '').replace(/\s+\d{5}\s+BESANCON(?:\s+CEDEX)?\s*$/i, '').trim();
  const m = withoutCity.match(/^(.+?)\s+(\d+(?:\s+[A-Z])?)\s+((?:GRANDE\s+RUE|RUE|PLACE|AVENUE|AV\.?|BOULEVARD|BD\.?|IMPASSE|SQUARE|QUAI|COURS|CHEMIN|PASSAGE|FAUBOURG)\b.*)$/i);
  if (m) return { name: m[1].trim(), number: m[2].trim(), street: m[3].trim() };
  return { name: withoutCity, number: '', street: '' };
}

function parseDistributionSurListe(lines) {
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
      const prev = i > 0 ? clean[i - 1] : '';
      const qm = line.match(/(\d+)\s+EX\b/i);
      const dm = line.match(/\bEX\s+([LMMJVSD]{1,7})\b/i);
      const im = line.match(/\((\d+)\)\s*$/);
      const addr = parseInlineSubscriberLine(prev);
      mondeEntries.push({ subscriber_id: im ? im[1] : null, name: addr.name, number: addr.number, street: addr.street, qty: qm ? Number(qm[1]) || 1 : 1, days: dm ? dm[1].toUpperCase() : 'MMJVSD' });
    }
  }
  return { mondeEntries, mairieErCount };
}

function parseSubscriberBlocks(lines) {
  const records = [];
  let current = [];
  lines.forEach((raw) => {
    const line = raw.trim();
    if (!line) return;
    current.push(line);
    const fm = line.match(/nombre d['’]exemplaire\s+(\d+)\s+Jours de livraison\s*:\s*([LMMJVSD]+)\s*\((\d+)\)/i);
    if (fm) {
      const qty = Number(fm[1]) || 1;
      const bodyLines = current.slice(0, -1);
      const pubLine = bodyLines.length ? bodyLines[bodyLines.length - 1] : '';
      const withoutCity = bodyLines.slice(0, -1).filter((l) => !/^\d{5}\s+BESANCON/i.test(l));
      const addrLine = withoutCity.length ? withoutCity[withoutCity.length - 1] : '';
      const am = addrLine.match(/^(\d+(?:\s?[A-Z])?)\s+(.+)$/i);
      const isMonde = /LE MONDE/i.test(pubLine);
      records.push({
        subscriber_id: fm[3], name: withoutCity.slice(0, -1).join(' - ').trim() || addrLine,
        number: am ? am[1].trim() : '', street: am ? am[2].trim() : addrLine,
        er_qty: isMonde ? 0 : qty, monde_qty: isMonde ? qty : 0, days: fm[2].toUpperCase(), note: 'From email',
      });
      current = [];
    }
  });
  return records;
}

function parseTourSections(tourContent) {
  const out = { messagesLibres: [], newSubs: [], stops: [], reactivations: [], hasDistributionSection: false, mondeEntries: [], mairieErCount: 0 };
  const lines = String(tourContent || '').split('\n');
  let mode = null;
  let buffer = [];
  function flush() {
    if (!buffer.length || !mode || mode === 'ignore') { buffer = []; return; }
    if (mode === 'libres') buffer.map((l) => l.trim()).filter((l) => l.length > 2 && !/^aucun/i.test(l) && !/^tourn[ée]e\s*:/i.test(l)).forEach((l) => out.messagesLibres.push(l));
    else if (mode === 'distribution') { const d = parseDistributionSurListe(buffer); out.mondeEntries.push(...d.mondeEntries); out.mairieErCount += d.mairieErCount; }
    else { const r = parseSubscriberBlocks(buffer); if (mode === 'new') out.newSubs.push(...r); else if (mode === 'stop') out.stops.push(...r); else if (mode === 'reactivate') out.reactivations.push(...r); }
    buffer = [];
  }
  lines.forEach((raw) => {
    const line = raw.trim();
    if (/^Messages libres\b/i.test(line)) { flush(); mode = 'libres'; return; }
    if (/^Messages du jour\b/i.test(line)) {
      flush();
      if (/Distribution sur liste/i.test(line)) { out.hasDistributionSection = true; mode = 'distribution'; }
      else if (/NOUVEL ABONNEMENT/i.test(line)) mode = 'new';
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

function matchExistingClient(clients, target) {
  if (target.subscriber_id) {
    const byId = clients.find((c) => c.subscriber_id && String(c.subscriber_id) === String(target.subscriber_id));
    if (byId) return byId;
  }
  const tName = normalizeKey(target.name).replace(/^(m|mme|mle|mr)\s+/, '');
  const tAddr = normalizeKey(`${target.number || ''} ${target.street || ''}`);
  if (tAddr) {
    const tokens = tName.split(' ').filter((tok) => tok.length >= 4);
    const byAddr = clients.find((c) => {
      const cAddr = normalizeKey(`${c.number || ''} ${c.street || ''}`);
      const cName = normalizeKey(c.name).replace(/^(m|mme|mle|mr)\s+/, '');
      if (cAddr !== tAddr) return false;
      return !tokens.length || tokens.some((tok) => cName.includes(tok)) || (cName && tName.includes(cName));
    });
    if (byAddr) return byAddr;
  }
  if (tName) return clients.find((c) => normalizeKey(c.name).replace(/^(m|mme|mle|mr)\s+/, '') === tName) || null;
  return null;
}

export async function parseAndApplyPastedEmail({ rawText, route, existingClients }) {
  const text = String(rawText || '').replace(/\r\n/g, '\n');
  const tours = route.depot_tour_codes && route.depot_tour_codes.length ? route.depot_tour_codes : ['BESANCON CENTRE - BOUCLE', 'BESANCON BATTANT', 'BESANCON MAIRIE LISTE'];
  const tourSections = splitByTours(text, tours);
  const dateStr = todayIso();
  const seenMsgs = new Set();
  const allMonde = [];
  let hasDist = false;
  let hasMairie = false;
  let mairieCount = 0;

  const summary = { messages: 0, newSubs: 0, stops: 0, reactivated: 0, mondeUpdated: 0, mondeCleared: 0, mondeAdded: 0, mairieCount: null };

  for (const { tour, content } of tourSections) {
    const sec = parseTourSections(content);
    if (sec.hasDistributionSection) {
      hasDist = true;
      allMonde.push(...sec.mondeEntries);
      if (/MAIRIE\s+LISTE/i.test(tour)) { hasMairie = true; mairieCount += sec.mairieErCount; }
    }
    for (const frLine of sec.messagesLibres) {
      const k = normalizeKey(frLine);
      if (!k || seenMsgs.has(k)) continue;
      seenMsgs.add(k);
      await sb.from('messages').insert({ route_id: route.id, msg_date: dateStr, tour, text_fr: frLine, text_en: frLine, pinned: true, type: 'info' });
      summary.messages++;
    }
    for (const stop of sec.stops) {
      const found = matchExistingClient(existingClients, stop);
      if (found) { await sb.from('clients').update({ status: 'stopped' }).eq('id', found.id); found.status = 'stopped'; summary.stops++; }
    }
    for (const sub of sec.reactivations) {
      const found = matchExistingClient(existingClients, sub);
      if (found) { await sb.from('clients').update({ status: 'active' }).eq('id', found.id); found.status = 'active'; summary.reactivated++; }
      else {
        await sb.from('clients').insert({ route_id: route.id, sort_order: 0, street: sub.street, number: sub.number, building_key: makeBuildingKey(sub.street, sub.number), name: sub.name, subscriber_id: sub.subscriber_id, er_qty: sub.er_qty, monde_qty: sub.monde_qty, days: sub.days, note: sub.note, status: 'new' });
        summary.newSubs++;
      }
    }
    for (const sub of sec.newSubs) {
      if (sub.subscriber_id && existingClients.some((c) => c.subscriber_id === sub.subscriber_id && c.status !== 'stopped')) continue;
      await sb.from('clients').insert({ route_id: route.id, sort_order: 0, street: sub.street, number: sub.number, building_key: makeBuildingKey(sub.street, sub.number), name: sub.name, subscriber_id: sub.subscriber_id, er_qty: sub.er_qty, monde_qty: sub.monde_qty, days: sub.days, note: sub.note, status: 'new' });
      summary.newSubs++;
    }
  }

  if (hasDist) {
    const matchedIds = new Map();
    const matchedDays = new Map();
    const unmatched = [];
    for (const entry of allMonde) {
      const found = matchExistingClient(existingClients, entry);
      if (found) { matchedIds.set(found.id, (matchedIds.get(found.id) || 0) + entry.qty); if (entry.days) matchedDays.set(found.id, entry.days); }
      else unmatched.push(entry);
    }
    for (const c of existingClients) {
      if (matchedIds.has(c.id)) {
        const patch = { monde_qty: matchedIds.get(c.id) };
        if (!c.monde_days && matchedDays.has(c.id)) patch.monde_days = matchedDays.get(c.id);
        await sb.from('clients').update(patch).eq('id', c.id);
        summary.mondeUpdated++;
      } else if (Number(c.monde_qty) > 0 && c.status !== 'stopped') {
        await sb.from('clients').update({ monde_qty: 0 }).eq('id', c.id);
        summary.mondeCleared++;
      }
    }
    for (const entry of unmatched) {
      await sb.from('clients').insert({ route_id: route.id, sort_order: 0, street: entry.street, number: entry.number, building_key: makeBuildingKey(entry.street, entry.number), name: entry.name, subscriber_id: entry.subscriber_id, er_qty: 0, monde_qty: entry.qty, days: entry.days || 'MMJVSD', monde_days: entry.days || 'MMJVSD', note: 'From email (Le Monde)', status: 'new' });
      summary.mondeAdded++;
    }
  }

  if (hasMairie) {
    summary.mairieCount = mairieCount;
    const baseline = Number(route.mairie_baseline) || 18;
    await sb.from('routes').update({ mairie_count: mairieCount }).eq('id', route.id);
    if (mairieCount !== baseline) {
      await sb.from('messages').insert({ route_id: route.id, msg_date: dateStr, tour: 'BESANCON MAIRIE LISTE', text_en: `Mairie: ${mairieCount} instead of ${baseline}`, text_fr: `Mairie : ${mairieCount} au lieu de ${baseline}`, pinned: true, type: 'mairie' });
    }
  }
  return summary;
}
