// Supabase Client, Auth, Delta Sync, Offline Queue, and Géoplateforme Geocoder

const CFG = window.APP_CONFIG || {};
export const sb = window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
});

export const QUEUE_KEY = 'tb_offline_queue_v2';

export function normalizeStr(str) {
  return String(str || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

export function makeBuildingKey(street, number) {
  const s = normalizeStr(street).replace(/[^a-z0-9]+/g, ' ').trim();
  const n = normalizeStr(number).replace(/[^a-z0-9]+/g, '').trim();
  return `${s}|${n}`;
}

export function todayIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function getMondayIso(date = new Date()) {
  const d = new Date(date.getTime());
  const diff = d.getDay() === 0 ? -6 : 1 - d.getDay();
  d.setDate(d.getDate() + diff);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function formatMagazinesForDb(magInput) {
  if (Array.isArray(magInput)) return magInput;
  if (!magInput) return [];
  return String(magInput)
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const [rawName, rawQty, rawDay] = part.split(':');
      const obj = { name: (rawName || '').trim(), qty: Math.max(1, Number(rawQty) || 1) };
      const day = (rawDay || '').trim();
      if (day) obj.day = day;
      return obj;
    })
    .filter((m) => m.name);
}

export function formatMagazinesToString(magJson) {
  if (!magJson) return '';
  if (typeof magJson === 'string') return magJson;
  if (!Array.isArray(magJson)) return '';
  return magJson
    .map((m) => (m.day ? `${m.name}:${m.qty || 1}:${m.day}` : `${m.name}:${m.qty || 1}`))
    .join(', ');
}

/* ============================================================================
 * CACHE & OFFLINE MUTATION QUEUE
 * ========================================================================== */
function routeCacheKey(routeId) {
  return `tb_route_cache_v2_${routeId}`;
}

export function loadRouteCache(routeId) {
  try {
    const raw = localStorage.getItem(routeCacheKey(routeId));
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function saveRouteCache(routeId, data) {
  try {
    localStorage.setItem(routeCacheKey(routeId), JSON.stringify(data));
  } catch {}
}

export function loadOfflineQueue() {
  try {
    const raw = localStorage.getItem(QUEUE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export function saveOfflineQueue(queue) {
  try {
    localStorage.setItem(QUEUE_KEY, JSON.stringify(queue));
  } catch {}
}

export function enqueueMutation(op) {
  const q = loadOfflineQueue();
  q.push({ ...op, queuedAt: new Date().toISOString() });
  saveOfflineQueue(q);
  return q.length;
}

async function executeMutation(op) {
  switch (op.type) {
    case 'upsertClient': {
      const { error } = await sb.from('clients').upsert(op.payload, { onConflict: 'id' });
      if (error) throw error;
      return;
    }
    case 'insertClient': {
      const { error } = await sb.from('clients').insert(op.payload);
      if (error) throw error;
      return;
    }
    case 'updateClient': {
      const { id, ...fields } = op.payload;
      const { error } = await sb.from('clients').update(fields).eq('id', id);
      if (error) throw error;
      return;
    }
    case 'batchUpdateOrder': {
      for (const u of op.updates) {
        const { error } = await sb
          .from('clients')
          .update({ sort_order: u.sort_order, status: u.status || 'active' })
          .eq('id', u.id);
        if (error) throw error;
      }
      return;
    }
    case 'insertDeliveryLog': {
      const { error } = await sb.from('delivery_logs').insert(op.payload);
      if (error) throw error;
      return;
    }
    case 'replaceDeliveryLog': {
      const { error: delErr } = await sb
        .from('delivery_logs')
        .delete()
        .eq('route_id', op.payload.route_id)
        .eq('client_id', op.payload.client_id)
        .eq('log_date', op.payload.log_date);
      if (delErr) throw delErr;
      const { error: insErr } = await sb.from('delivery_logs').insert(op.payload);
      if (insErr) throw insErr;
      return;
    }
    case 'deleteDeliveryLog': {
      let q = sb
        .from('delivery_logs')
        .delete()
        .eq('route_id', op.payload.route_id)
        .eq('client_id', op.payload.client_id)
        .eq('log_date', op.payload.log_date);
      if (op.payload.issue_type) q = q.eq('issue_type', op.payload.issue_type);
      const { error } = await q;
      if (error) throw error;
      return;
    }
    case 'upsertMagBatch': {
      const { error } = await sb
        .from('magazine_batches')
        .upsert(op.payload, { onConflict: 'route_id,week_start,batch_type' });
      if (error) throw error;
      return;
    }
    case 'upsertSession': {
      const { error } = await sb.from('route_sessions').upsert(op.payload, { onConflict: 'id' });
      if (error) throw error;
      return;
    }
    case 'deleteSession': {
      const { error } = await sb.from('route_sessions').delete().eq('id', op.payload.id);
      if (error) throw error;
      return;
    }
    case 'updateRoute': {
      const { id, ...fields } = op.payload;
      const { error } = await sb.from('routes').update(fields).eq('id', id);
      if (error) throw error;
      return;
    }
    case 'insertPublication': {
      const { error } = await sb.from('publications').insert(op.payload);
      if (error) throw error;
      return;
    }
    case 'updatePublication': {
      const { id, ...fields } = op.payload;
      const { error } = await sb.from('publications').update(fields).eq('id', id);
      if (error) throw error;
      return;
    }
    case 'insertDelegation': {
      const { error } = await sb.from('route_delegations').insert(op.payload);
      if (error) throw error;
      return;
    }
    case 'deleteDelegation': {
      const { error } = await sb.from('route_delegations').delete().eq('id', op.payload.id);
      if (error) throw error;
      return;
    }
    case 'updateProfile': {
      const { id, ...fields } = op.payload;
      const { error } = await sb.from('profiles').update(fields).eq('id', id);
      if (error) throw error;
      return;
    }
    default:
      return;
  }
}

export async function mutateOrQueue(op) {
  if (!navigator.onLine) {
    enqueueMutation(op);
    return { ok: true, queued: true };
  }
  try {
    await executeMutation(op);
    return { ok: true, queued: false };
  } catch (err) {
    console.warn('Mutation queued offline:', op.type, err);
    enqueueMutation(op);
    return { ok: false, queued: true, error: err };
  }
}

export async function flushOfflineQueue() {
  if (!navigator.onLine) return loadOfflineQueue().length;
  const q = loadOfflineQueue();
  if (!q.length) return 0;

  const remaining = [];
  for (const op of q) {
    try {
      await executeMutation(op);
    } catch (err) {
      console.warn('Flush failed for op:', op.type, err);
      remaining.push(op);
    }
  }
  saveOfflineQueue(remaining);
  return remaining.length;
}

/* ============================================================================
 * AUTH & ROUTES
 * ========================================================================== */
export async function getCurrentSession() {
  const { data, error } = await sb.auth.getSession();
  if (error) throw error;
  return data.session;
}

export async function signInWithMagicLink(email) {
  const redirectTo = window.location.origin + window.location.pathname;
  const { error } = await sb.auth.signInWithOtp({
    email: email.trim(),
    options: { emailRedirectTo: redirectTo },
  });
  if (error) throw error;
}

export async function signInWithGoogle() {
  const redirectTo = window.location.origin + window.location.pathname;
  const { error } = await sb.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo },
  });
  if (error) throw error;
}

export async function signOut() {
  const { error } = await sb.auth.signOut();
  if (error) throw error;
}

export async function claimPendingInvites() {
  try {
    const { data, error } = await sb.rpc('claim_pending_invites');
    if (error) {
      console.warn('claim_pending_invites:', error.message);
      return 0;
    }
    return data || 0;
  } catch {
    return 0;
  }
}

export async function createRouteRpc({ name, depotTourCodes, inboundSlug, mairieBaseline = 18, language = 'en' }) {
  const { data, error } = await sb.rpc('create_route', {
    p_name: name,
    p_depot_tour_codes: depotTourCodes || [],
    p_inbound_slug: inboundSlug || null,
    p_mairie_baseline: Number(mairieBaseline) || 18,
    p_language: language || 'en',
  });
  if (error) throw error;
  return data;
}

export async function fetchUserRoutes() {
  const { data, error } = await sb.from('routes').select('*').eq('active', true).order('created_at', { ascending: true });
  if (error) throw error;
  return data || [];
}

export async function fetchCurrentProfile(userId) {
  if (!userId) return null;
  try {
    const { data, error } = await sb.from('profiles').select('*').eq('id', userId).maybeSingle();
    if (error) return null;
    return data || null;
  } catch {
    return null;
  }
}

export async function fetchRouteDelegations(routeId) {
  const { data, error } = await sb
    .from('route_delegations')
    .select('*')
    .eq('route_id', routeId)
    .order('start_date', { ascending: true });
  if (error) throw error;
  return data || [];
}

export async function createRouteDelegation({ routeId, email, startDate, endDate, createdBy }) {
  const { data, error } = await sb
    .from('route_delegations')
    .insert({
      route_id: routeId,
      substitute_email: email.trim().toLowerCase(),
      start_date: startDate,
      end_date: endDate,
      created_by: createdBy || null,
    })
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function deleteRouteDelegation(delegationId) {
  const { error } = await sb.from('route_delegations').delete().eq('id', delegationId);
  if (error) throw error;
}

/* ============================================================================
 * DELTA SYNC (Full on first load; incremental updated_at > last_synced_at after)
 * ========================================================================== */
export async function syncRouteData(routeId, { forceFull = false } = {}) {
  await flushOfflineQueue();

  const today = todayIso();
  const weekStart = getMondayIso();
  const existingCache = forceFull ? null : loadRouteCache(routeId);
  // Trigger one automatic full sync per calendar day on first morning open (clears hard-deleted rows)
  const needsDailyFull = !existingCache || existingCache.last_full_sync_date !== today;
  const effectiveForceFull = forceFull || needsDailyFull;
  const lastSyncedAt = !effectiveForceFull && existingCache && existingCache.last_synced_at ? existingCache.last_synced_at : null;
  const isDelta = Boolean(lastSyncedAt);

  // 1. Route metadata
  const routeReq = sb.from('routes').select('*').eq('id', routeId).single();

  // 2. Clients (full or delta)
  let clientsReq = sb.from('clients').select('*').eq('route_id', routeId);
  if (isDelta) {
    clientsReq = clientsReq.gt('updated_at', lastSyncedAt);
  } else {
    clientsReq = clientsReq.order('sort_order', { ascending: true });
  }

  // 3. Messages (full latest 50 or delta)
  let msgsReq = sb.from('messages').select('*').eq('route_id', routeId).order('created_at', { ascending: false });
  if (isDelta) {
    msgsReq = msgsReq.gt('created_at', lastSyncedAt);
  } else {
    msgsReq = msgsReq.limit(50);
  }

  // 4. Magazine batches (current week + any pending/postponed)
  const magsReq = sb
    .from('magazine_batches')
    .select('*')
    .eq('route_id', routeId)
    .or(`week_start.gte.${weekStart},status.eq.pending,status.eq.postponed`);

  // 5. Today's delivery logs
  const logsReq = sb
    .from('delivery_logs')
    .select('*')
    .eq('route_id', routeId)
    .eq('log_date', today)
    .order('created_at', { ascending: true });

  // 6. Today's route session
  const sessReq = sb
    .from('route_sessions')
    .select('*')
    .eq('route_id', routeId)
    .eq('session_date', today)
    .order('created_at', { ascending: false })
    .limit(1);

  // 7. Route delegations
  const delegsReq = sb
    .from('route_delegations')
    .select('*')
    .eq('route_id', routeId)
    .order('start_date', { ascending: true });

  const [routeRes, clientsRes, msgsRes, magsRes, logsRes, sessRes, delegsRes] = await Promise.all([
    routeReq,
    clientsReq,
    msgsReq,
    magsReq,
    logsReq,
    sessReq,
    delegsReq,
  ]);

  if (routeRes.error) throw routeRes.error;
  if (clientsRes.error) throw clientsRes.error;
  if (msgsRes.error) throw msgsRes.error;
  if (magsRes.error) throw magsRes.error;
  if (logsRes.error) throw logsRes.error;
  if (sessRes.error) throw sessRes.error;

  const delegations = delegsRes.error ? (existingCache && existingCache.delegations) || [] : delegsRes.data || [];

  // 8. Depot & depot publications (multi-depot dynamic catalog)
  let depot = (existingCache && existingCache.depot) || null;
  let publications = (existingCache && existingCache.publications) || [];
  const depotId = routeRes.data && routeRes.data.depot_id;
  if (depotId) {
    const [depotRes, pubsRes] = await Promise.all([
      sb.from('depots').select('*').eq('id', depotId).maybeSingle(),
      sb.from('publications').select('*').eq('depot_id', depotId).order('sort_order', { ascending: true }),
    ]);
    if (!depotRes.error && depotRes.data) depot = depotRes.data;
    if (!pubsRes.error && Array.isArray(pubsRes.data)) publications = pubsRes.data;
  }

  // Merge clients (Delta Sync preserves soft-deleted status='stopped' updates!)
  let mergedClients;
  if (isDelta && existingCache && Array.isArray(existingCache.clients)) {
    const map = new Map(existingCache.clients.map((c) => [c.id, c]));
    (clientsRes.data || []).forEach((c) => map.set(c.id, c));
    mergedClients = Array.from(map.values()).sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0));
  } else {
    mergedClients = (clientsRes.data || []).sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0));
  }

  // Merge messages
  let mergedMessages;
  if (isDelta && existingCache && Array.isArray(existingCache.messages)) {
    const map = new Map(existingCache.messages.map((m) => [m.id, m]));
    (msgsRes.data || []).forEach((m) => map.set(m.id, m));
    mergedMessages = Array.from(map.values())
      .sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')))
      .slice(0, 50);
  } else {
    mergedMessages = (msgsRes.data || []).slice(0, 50);
  }

  // Ensure current week has Mon & Thu batch rows in UI (auto-seed if missing)
  let magBatches = magsRes.data || [];
  const hasMon = magBatches.some((b) => b.week_start === weekStart && b.batch_type === 'mon');
  const hasThu = magBatches.some((b) => b.week_start === weekStart && b.batch_type === 'thu');
  const toSeed = [];
  if (!hasMon) toSeed.push({ route_id: routeId, week_start: weekStart, batch_type: 'mon', status: 'pending' });
  if (!hasThu) toSeed.push({ route_id: routeId, week_start: weekStart, batch_type: 'thu', status: 'pending' });
  if (toSeed.length) {
    const { data: seeded } = await sb
      .from('magazine_batches')
      .upsert(toSeed, { onConflict: 'route_id,week_start,batch_type' })
      .select();
    if (seeded && seeded.length) {
      const mMap = new Map(magBatches.map((b) => [`${b.week_start}_${b.batch_type}`, b]));
      seeded.forEach((b) => mMap.set(`${b.week_start}_${b.batch_type}`, b));
      magBatches = Array.from(mMap.values());
    }
  }

  // Derive last_synced_at from max(server updated_at/created_at) minus 60s overlap to prevent client clock skew gaps
  let maxServerMs = 0;
  const trackTs = (val) => {
    if (!val) return;
    const ms = Date.parse(val);
    if (Number.isFinite(ms) && ms > maxServerMs) maxServerMs = ms;
  };
  trackTs(routeRes.data && routeRes.data.updated_at);
  mergedClients.forEach((c) => trackTs(c.updated_at));
  mergedMessages.forEach((m) => trackTs(m.created_at));
  magBatches.forEach((b) => trackTs(b.updated_at));
  const safeCursorMs = maxServerMs > 0 ? maxServerMs - 60000 : Date.now() - 60000;
  const nextLastSyncedAt = new Date(safeCursorMs).toISOString();

  const result = {
    route: routeRes.data,
    depot,
    publications,
    delegations,
    clients: mergedClients,
    messages: mergedMessages,
    magBatches,
    deliveryLogs: logsRes.data || [],
    session: (sessRes.data && sessRes.data[0]) || null,
    last_synced_at: nextLastSyncedAt,
    last_full_sync_date: effectiveForceFull ? today : (existingCache && existingCache.last_full_sync_date) || today,
    isDelta,
  };

  saveRouteCache(routeId, result);
  return result;
}

/* ============================================================================
 * DYNAMIC GEOCODING (France Géoplateforme for France; Nominatim globally)
 * ========================================================================== */
export async function geocodeAddress(number, street, opts = {}) {
  const loc = typeof opts === 'string' ? { city: opts } : opts || {};
  const city = String(loc.city || '').trim();
  const postalCode = String(loc.postalCode || '').trim();
  const country = String(loc.country || 'France').trim();
  const q = [number, street, postalCode, city, country].filter(Boolean).join(' ').trim();
  if (!q) return null;
  try {
    const isFrance = !country || /^fr(ance)?$/i.test(country);
    if (isFrance) {
      let url = `https://data.geopf.fr/geocodage/search/?q=${encodeURIComponent(q)}&limit=1`;
      if (/^\d{5}$/.test(postalCode)) url += `&postcode=${encodeURIComponent(postalCode)}`;
      const res = await fetch(url);
      if (!res.ok) return null;
      const data = await res.json();
      const feat = data && data.features && data.features[0];
      if (!feat || !feat.geometry || !Array.isArray(feat.geometry.coordinates)) return null;
      const [lng, lat] = feat.geometry.coordinates;
      return { lat: Number(lat), lng: Number(lng) };
    }
    const nomUrl = `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(q)}`;
    const res = await fetch(nomUrl, { headers: { Accept: 'application/json' } });
    if (!res.ok) return null;
    const arr = await res.json();
    const first = Array.isArray(arr) && arr[0];
    if (!first) return null;
    return { lat: Number(first.lat), lng: Number(first.lon) };
  } catch {
    return null;
  }
}
