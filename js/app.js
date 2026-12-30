import {
  sb,
  getCurrentSession,
  signInWithMagicLink,
  signInWithGoogle,
  signOut,
  claimPendingInvites,
  createRouteRpc,
  fetchUserRoutes,
  fetchCurrentProfile,
  fetchRouteDelegations,
  createRouteDelegation,
  deleteRouteDelegation,
  syncRouteData,
  loadRouteCache,
  saveRouteCache,
  loadOfflineQueue,
  mutateOrQueue,
  geocodeAddress,
  makeBuildingKey,
  normalizeStr,
  todayIso,
  formatMagazinesForDb,
  formatMagazinesToString,
} from './db.js';
import { parseAndApplyPastedEmail } from './email-parser.js';
import { NavigateController, groupClientsByBuilding, computeRouteDistanceKm } from './navigate.js';

const I18N = {
  en: {
    daysShort: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
    daysFull: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'],
    nav: { home: 'Home', navigate: 'Navigate', clients: 'Clients', mags: 'Mags', messages: 'Messages', settings: 'Settings' },
    startTodaysRoute: "Start Today's Route",
    startRouteBtn: 'Start Route',
    resumeRouteBtn: 'Resume Navigation',
    morningBagCount: 'Morning Bag Count',
    lastSynced: (hhmm) => (hhmm ? `Last synced: ${hhmm}` : 'Not synced yet'),
    stopsCount: (n) => `${n} stops`,
    missedTodayMeta: (n) => (n === 0 ? '0 missed today' : `${n} missed today`),
    newClientsAlert: (n) => `${n} new to place`,
    searchPlaceholder: 'Search street, name, magazine...',
    pending: 'Pending',
    postponed: 'Postponed',
    delivered: 'Delivered',
    assignedOnDay: (d) => `On ${d} Route`,
    viewClients: 'View Clients',
    markDelivered: 'Mark Batch Delivered',
    batchClients: (n) => `${n} magazine stops in route order`,
    exitBatch: 'Show Full Route',
    newClientsTitle: 'New Clients — Drag Into Route',
    newClientsHint: 'Drag the handle into your route below, or tap Place.',
    placeBtn: 'Place',
    routeStops: 'Route Stops',
    swipeMissed: 'Missed',
    finishRoute: 'Finish Route',
    missedTitle: 'Log Missed Delivery',
    reasons: ["Door didn't open", 'Paper not received', 'Qty less', 'Other'],
    noteOptional: 'Optional note',
    notePlaceholder: 'e.g. Code 1315 failed',
    cancel: 'Cancel',
    saveMissed: 'Log Missed',
    addClientTitle: 'Add New Client',
    editClientTitle: 'Edit Client',
    clientSub: 'Syncs to Supabase & geocodes address automatically',
    markStopped: 'Mark Stopped (soft-delete for Delta Sync)',
    saveClient: 'Save Client',
    clientAdded: 'Client added',
    clientUpdated: 'Client updated',
    clientStopped: 'Client marked Stopped',
    undone: 'Action undone',
    undo: 'UNDO',
    messagesTitle: 'Messages & Alerts',
    messagesSub: 'Latest 50 messages for this route',
    noMessages: 'No messages yet.',
    magsTitle: 'Magazine Batches',
    magsSub: 'Weekly Monday & Thursday magazine batches',
    magSwipeLeft: 'Postpone / Hide',
    magSwipeRight: (d) => `Add to ${d}`,
    magSwipeHint: 'Swipe left to postpone & hide · Swipe right to add to today’s route',
    batchPostponed: (b) => `${b} postponed (hidden from route)`,
    batchAssignedToday: (b, d) => `${b} added to ${d}’s route`,
    batchMarked: (b) => `${b} marked delivered`,
    allMagsDelivered: 'No magazine batches yet.',
    settingsTitle: 'Settings',
    profileTitle: 'Courier Profile',
    profileSub: 'Stored locally on your phone (works offline)',
    profilePhotoHint: 'Tap photo to pick from gallery',
    changePhoto: 'Change Photo',
    deletePhoto: 'Delete Photo',
    photoDeleted: 'Profile photo removed',
    courierName: 'Your Name',
    saveProfile: 'Save Profile',
    profileSaved: 'Profile saved',
    language: 'Language',
    placeTitle: 'Place New Client',
    placeSelectLabel: 'Insert directly after stop:',
    placeTop: 'At the very top of the route',
    confirmPlace: 'Save Position',
    noStops: 'No active stops for this day / filter.',
    synced: 'Synced with Supabase',
    savedOffline: 'Saved offline — queued for sync',
    syncFailed: 'Offline — showing cached data',
    tourLogged: 'Route Complete!',
    missedLogged: 'Missed delivery logged',
    orderSaved: 'Route position saved',
    editModeOn: 'Edit mode ON',
    editModeOff: 'Edit mode OFF',
    wakeOn: 'Screen Wake Lock ON',
    wakeOff: 'Screen Wake Lock OFF',
    wakeUnsupported: 'Wake Lock not supported on this browser',
    mairieNotice: (n, base) => `Mairie: ${n} instead of ${base}`,
    tourDoneAt: (hhmm) => `Finished at ${hhmm}`,
    allFilter: 'All',
    notDelivered: 'Not Delivered',
    undoNotDelivered: 'Undo Not Delivered',
    recenter: '▲ Re-centre',
    stopsTitle: 'Stops',
    endOfRoute: (n) => `End of Route · ${n} stops`,
    routeComplete: 'Route Complete',
    durationWord: 'Duration',
    completedWord: 'completed',
    missedWord: 'missed',
    tomorrowsPreview: "Tomorrow's Preview",
    baseSchedule: 'Base schedule',
    updatedPill: 'Updated',
    resetBtn: 'Reset',
    reopenBtn: 'Re-open',
    totalWord: 'total',
    offlineDirection: 'Offline Direction',
    noGpsCoords: 'No GPS / coords',
    noPubsScheduled: 'No publications scheduled.',
    navProgress: (passed, total, km) => `${passed} of ${total} stops · ${km} km left`,
    stopCounter: (idx, total, clients) => `Stop ${idx} / ${total}${clients > 1 ? ` · ${clients} clients` : ''}`,
    clientsTotal: (n) => `${n} clients`,
    stopWord: 'stop',
    monMags: 'Monday Magazines',
    thuMags: 'Thursday Magazines',
    managePubs: 'Manage Publications',
    addPub: '+ Add Publication',
    editPubTitle: 'Edit Publication',
    addPubTitle: 'Add Publication',
    archiveBtn: 'Archive',
    reactivateBtn: 'Reactivate',
    archivedTag: 'Archived',
    pubSaved: 'Publication saved',
    pubUpdated: 'Publication updated',
    substituteAccess: 'Substitute Access',
    substituteSub: 'Grant date-bounded access to a substitute courier by email.',
    subEmailLabel: 'Substitute Email',
    startDateLabel: 'Start Date',
    endDateLabel: 'End Date',
    addSubBtn: 'Grant Access',
    revokeBtn: 'Revoke',
    noDelegations: 'No active or upcoming delegations.',
    delegationAdded: (e) => `Substitute access granted to ${e}`,
    delegationRevoked: 'Substitute access revoked',
    ridingTitle: 'Navigation',
    spokenArrivalsTitle: 'Spoken arrivals',
    spokenArrivalsSub: 'Speak address & client name via speechSynthesis',
    mapThemeLabel: 'Navigate Map Theme',
    darkTheme: 'Dark',
    libertyTheme: 'Liberty',
    routeSetupAdmin: 'Route Setup & Admin',
    forceFullSync: 'Force Full Sync',
    signOut: 'Sign Out',
    signedInAs: 'Signed in as',
    offlineQueue: 'Offline queue',
    closeBtn: 'Close',
    noMatchingStops: 'No matching stops.',
    magazinesFilter: 'Magazines',
    notDeliveredFilter: (n) => `Not Delivered (${n})`,
    openInMaps: 'Open in Maps ↗',
    doorCodeLabel: 'Door Code',
    noteLabel: 'Note',
    subscriberIdLabel: 'Subscriber ID',
    erScheduleLabel: 'ER Schedule',
    leMondeLabel: 'Le Monde',
    magazinesLabel: 'Magazines',
    noExtraDetails: 'No extra details.',
    noMagsAssigned: 'No magazines assigned.',
    addMagBtn: '+ Add',
    selectMag: 'Select magazine…',
    saveBtn: 'Save',
    nameLabel: 'Name',
    typeLabel: 'Type',
    colorLabel: 'Color',
    defaultDaysLabel: 'Default Days',
    dailyType: 'Daily',
    magazineType: 'Magazine',
    searchStopPlaceholder: 'Search stop...',
    sessionReopened: 'Session re-opened',
    timerReset: 'Timer reset',
  },
  fr: {
    daysShort: ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'],
    daysFull: ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'],
    nav: { home: 'Accueil', navigate: 'Naviguer', clients: 'Clients', mags: 'Mags', messages: 'Messages', settings: 'Réglages' },
    startTodaysRoute: 'Tournée du jour',
    startRouteBtn: 'Démarrer la tournée',
    resumeRouteBtn: 'Reprendre la navigation',
    morningBagCount: 'Sac du matin',
    lastSynced: (hhmm) => (hhmm ? `Dernière sync : ${hhmm}` : 'Pas encore synchronisé'),
    stopsCount: (n) => `${n} arrêts`,
    missedTodayMeta: (n) => (n === 0 ? '0 manqué aujourd’hui' : `${n} manqué(s) aujourd’hui`),
    newClientsAlert: (n) => `${n} nouveau(x) à placer`,
    searchPlaceholder: 'Chercher rue, nom, magazine...',
    pending: 'En attente',
    postponed: 'Reporté',
    delivered: 'Livré',
    assignedOnDay: (d) => `Sur tournée ${d}`,
    viewClients: 'Voir clients',
    markDelivered: 'Marquer livré',
    batchClients: (n) => `${n} arrêts magazines dans l'ordre`,
    exitBatch: 'Voir toute la tournée',
    newClientsTitle: 'Nouveaux abonnés — Glisser dans la tournée',
    newClientsHint: 'Glissez la poignée dans votre tournée, ou touchez Placer.',
    placeBtn: 'Placer',
    routeStops: 'Arrêts de la tournée',
    swipeMissed: 'Manqué',
    finishRoute: 'Terminer la tournée',
    missedTitle: 'Signaler un arrêt manqué',
    reasons: ['Porte fermée', 'Journal non reçu', 'Quantité manquante', 'Autre'],
    noteOptional: 'Note (optionnel)',
    notePlaceholder: 'ex. Code 1315 ne fonctionne pas',
    cancel: 'Annuler',
    saveMissed: 'Enregistrer',
    addClientTitle: 'Ajouter un abonné',
    editClientTitle: 'Modifier l’abonné',
    clientSub: 'Synchronisé avec Supabase & géocodage auto',
    markStopped: 'Arrêter l’abonné (conservation Delta Sync)',
    saveClient: 'Enregistrer',
    clientAdded: 'Abonné ajouté',
    clientUpdated: 'Abonné mis à jour',
    clientStopped: 'Abonné marqué arrêté',
    undone: 'Action annulée',
    undo: 'ANNULER',
    messagesTitle: 'Messages & Alertes',
    messagesSub: '50 derniers messages pour cette tournée',
    noMessages: 'Aucun message pour le moment.',
    magsTitle: 'Lots Magazines',
    magsSub: 'Suivi hebdomadaire des magazines lundi & jeudi',
    magSwipeLeft: 'Reporter / Masquer',
    magSwipeRight: (d) => `Ajouter à ${d}`,
    magSwipeHint: 'Glisser à gauche : reporter & masquer · À droite : ajouter à aujourd’hui',
    batchPostponed: (b) => `${b} reporté (masqué de la tournée)`,
    batchAssignedToday: (b, d) => `${b} ajouté à la tournée de ${d}`,
    batchMarked: (b) => `${b} marqué livré`,
    allMagsDelivered: 'Aucun lot magazine.',
    settingsTitle: 'Réglages',
    profileTitle: 'Profil Porteur',
    profileSub: 'Stocké localement sur votre téléphone (hors ligne)',
    profilePhotoHint: 'Touchez la photo pour choisir dans la galerie',
    changePhoto: 'Changer la photo',
    deletePhoto: 'Supprimer',
    photoDeleted: 'Photo de profil supprimée',
    courierName: 'Votre nom',
    saveProfile: 'Enregistrer le profil',
    profileSaved: 'Profil enregistré',
    language: 'Langue',
    placeTitle: 'Placer le nouvel abonné',
    placeSelectLabel: 'Insérer juste après :',
    placeTop: 'Tout en haut de la tournée',
    confirmPlace: 'Enregistrer',
    noStops: 'Aucun arrêt actif pour ce jour / filtre.',
    synced: 'Synchronisé avec Supabase',
    savedOffline: 'Enregistré hors ligne — en attente de sync',
    syncFailed: 'Hors ligne — données en cache affichées',
    tourLogged: 'Tournée terminée !',
    missedLogged: 'Arrêt manqué enregistré',
    orderSaved: 'Ordre enregistré',
    editModeOn: 'Mode édition ACTIVÉ',
    editModeOff: 'Mode édition DÉSACTIVÉ',
    wakeOn: 'Écran maintenu allumé ACTIVÉ',
    wakeOff: 'Écran maintenu allumé DÉSACTIVÉ',
    wakeUnsupported: 'Wake Lock non pris en charge',
    mairieNotice: (n, base) => `Mairie : ${n} au lieu de ${base}`,
    tourDoneAt: (hhmm) => `Terminée à ${hhmm}`,
    allFilter: 'Tous',
    notDelivered: 'Non livré',
    undoNotDelivered: 'Annuler non livré',
    recenter: '▲ Recentrer',
    stopsTitle: 'Arrêts',
    endOfRoute: (n) => `Fin de tournée · ${n} arrêts`,
    routeComplete: 'Tournée terminée',
    durationWord: 'Durée',
    completedWord: 'livrés',
    missedWord: 'manqués',
    tomorrowsPreview: 'Aperçu de demain',
    baseSchedule: 'Planning habituel',
    updatedPill: 'Mis à jour',
    resetBtn: 'Réinitialiser',
    reopenBtn: 'Rouvrir',
    totalWord: 'total',
    offlineDirection: 'Direction hors ligne',
    noGpsCoords: 'Pas de GPS / coord.',
    noPubsScheduled: 'Aucune parution prévue.',
    navProgress: (passed, total, km) => `${passed} sur ${total} arrêts · ${km} km restants`,
    stopCounter: (idx, total, clients) => `Arrêt ${idx} / ${total}${clients > 1 ? ` · ${clients} clients` : ''}`,
    clientsTotal: (n) => `${n} clients`,
    stopWord: 'arrêt',
    monMags: 'Magazines Lundi',
    thuMags: 'Magazines Jeudi',
    managePubs: 'Gérer les parutions',
    addPub: '+ Ajouter parution',
    editPubTitle: 'Modifier la parution',
    addPubTitle: 'Ajouter une parution',
    archiveBtn: 'Archiver',
    reactivateBtn: 'Réactiver',
    archivedTag: 'Archivé',
    pubSaved: 'Parution enregistrée',
    pubUpdated: 'Parution mise à jour',
    substituteAccess: 'Accès remplaçant',
    substituteSub: 'Autorisez un porteur remplaçant par e-mail sur une période donnée.',
    subEmailLabel: 'E-mail du remplaçant',
    startDateLabel: 'Date de début',
    endDateLabel: 'Date de fin',
    addSubBtn: 'Accorder l’accès',
    revokeBtn: 'Révoquer',
    noDelegations: 'Aucune délégation active ou à venir.',
    delegationAdded: (e) => `Accès accordé à ${e}`,
    delegationRevoked: 'Accès remplaçant révoqué',
    ridingTitle: 'Navigation',
    spokenArrivalsTitle: 'Annonces vocales',
    spokenArrivalsSub: 'Annonce l’adresse et le nom via synthèse vocale',
    mapThemeLabel: 'Thème de la carte',
    darkTheme: 'Sombre',
    libertyTheme: 'Clair',
    routeSetupAdmin: 'Configuration & Admin',
    forceFullSync: 'Sync complète',
    signOut: 'Déconnexion',
    signedInAs: 'Connecté en tant que',
    offlineQueue: 'File hors ligne',
    closeBtn: 'Fermer',
    noMatchingStops: 'Aucun arrêt correspondant.',
    magazinesFilter: 'Magazines',
    notDeliveredFilter: (n) => `Non livrés (${n})`,
    openInMaps: 'Ouvrir dans Maps ↗',
    doorCodeLabel: 'Code porte',
    noteLabel: 'Note',
    subscriberIdLabel: 'N° abonné',
    erScheduleLabel: 'Jours ER',
    leMondeLabel: 'Le Monde',
    magazinesLabel: 'Magazines',
    noExtraDetails: 'Aucun détail supplémentaire.',
    noMagsAssigned: 'Aucun magazine assigné.',
    addMagBtn: '+ Ajouter',
    selectMag: 'Choisir un magazine…',
    saveBtn: 'Enregistrer',
    nameLabel: 'Nom',
    typeLabel: 'Type',
    colorLabel: 'Couleur',
    defaultDaysLabel: 'Jours par défaut',
    dailyType: 'Quotidien',
    magazineType: 'Magazine',
    searchStopPlaceholder: 'Chercher un arrêt...',
    sessionReopened: 'Tournée rouverte',
    timerReset: 'Chrono réinitialisé',
  },
};

const FALLBACK_PUB_COLOR = '#64748B';

function getAllPublications() {
  return Array.isArray(state.publications) ? state.publications : [];
}

function getActivePublications() {
  return getAllPublications().filter((p) => p.active !== false);
}

function getActiveMagPublications() {
  return getActivePublications().filter((p) => p.type === 'magazine');
}

function findPublicationByName(name) {
  const k = normalizeStr(name);
  if (!k) return null;
  const pubs = getAllPublications();
  // Exact normalized match first
  const exact = pubs.find((p) => normalizeStr(p.name) === k);
  if (exact) return exact;
  // Common press abbreviations / spacing aliases
  const compact = k.replace(/\s+/g, '');
  return (
    pubs.find((p) => {
      const pn = normalizeStr(p.name);
      if (pn.replace(/\s+/g, '') === compact) return true;
      if (k === 'er' && pn.includes('est republicain')) return true;
      if (k === 'ici' && pn.includes('ici')) return true;
      if (k === 'monde' && pn.includes('monde')) return true;
      if (k === 'point' && pn.includes('le point')) return true;
      return false;
    }) || null
  );
}

function getPubColor(nameOrKey) {
  const pub = findPublicationByName(nameOrKey);
  return (pub && pub.color) || FALLBACK_PUB_COLOR;
}

function getDefaultMagDayForName(name) {
  const pub = findPublicationByName(name);
  if (!pub || !pub.default_days) return '';
  return String(pub.default_days).trim();
}

const LS = {
  LANG: 'tb_p2_lang',
  PROFILE: 'tb_p2_profile',
  ACTIVE_ROUTE: 'tb_p2_active_route',
  SEEN_MSGS: 'tb_p2_seen_msgs',
  RIDING: 'tb_p2_riding_prefs',
  NAV_IDX: 'tb_p2_nav_idx',
};

function loadTodayNavIdx() {
  const saved = loadJson(LS.NAV_IDX, null);
  if (saved && saved.date === todayIso() && Number.isInteger(saved.idx) && saved.idx >= 0) {
    return saved.idx;
  }
  return 0;
}

function saveTodayNavIdx(idx) {
  try {
    localStorage.setItem(LS.NAV_IDX, JSON.stringify({ date: todayIso(), idx: Math.max(0, Number(idx) || 0) }));
  } catch {}
}

const TAB_ORDER = ['home', 'navigate', 'clients', 'mags', 'settings'];
const BUSINESS_REGEX =
  /\b(sarl|mairie|bibliotheque|mediatheque|hotel|ehpad|salon|cafe|bar|restaurant|brasserie|tribunal|lycee|college|credit|banque|bnp|cabinet|centre|rectorat|prefecture|gendarmerie|france bleu|universite|optic|radio|agence|residence|communaute|paroisse|syndicat|boulangerie|intermed|doubs|region|gbm|ville de|groupe|direction|orchestre|maison de|fournil|green man|locanda|best western|carpe diem|figaro|intranquille|alsacien|berthom|kilarney|chez marcel|foyer|atelier|office|bureau)\b/i;

function loadJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

const state = {
  session: null,
  user: null,
  dbProfile: null,
  initError: null,
  routes: [],
  activeRouteId: localStorage.getItem(LS.ACTIVE_ROUTE) || null,
  activeRoute: null,
  activeDepot: null,
  publications: [],
  delegations: [],
  clients: [],
  messages: [],
  magBatches: [],
  deliveryLogs: [],
  routeSession: null,
  lastSyncedAtIso: '',
  activeTab: 'home',
  lang: localStorage.getItem(LS.LANG) || 'en',
  profile: loadJson(LS.PROFILE, { name: '', photo: '' }),
  riding: loadJson(LS.RIDING, { spokenArrivals: false }),
  selectedDay: getTodayIndex(),
  lastDateIso: todayIso(),
  showDoneMissedList: false,
  search: '',
  pubFilter: 'all',
  activeBatchFilter: null,
  editMode: false,
  expandedClientId: null,
  wakeLockEnabled: false,
  syncing: false,
  navActiveIdx: loadTodayNavIdx(),
  navHud: { hasGps: false, isPannedAway: false, showRecenter: false, mapUnavailable: false, distanceMeters: null, bearing: 0, styleKey: 'dark' },
  stopsDrawerPub: 'all',
  stopsDrawerSearch: '',
  modalClient: null,
  editingClientId: null,
  editingMags: [],
  editingPubId: null,
  selectedReason: '',
  placeClientId: null,
  csvParsed: null,
};

const t = () => I18N[state.lang] || I18N.en;
const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent);

function getTodayIndex() {
  const g = new Date().getDay();
  return g === 0 ? 6 : g - 1;
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function isSafeDataImage(src) {
  return typeof src === 'string' && /^data:image\/(png|jpe?g|webp|gif);base64,/i.test(src);
}

function formatTimeLocalized(dateInput) {
  if (!dateInput) return '';
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(d.getTime())) return '';
  try {
    if (state.lang === 'fr') {
      return new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit', hour12: false }).format(d);
    }
    return new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', hour12: true }).format(d);
  } catch {
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }
}

function formatShortDateLocalized(dateInput) {
  if (!dateInput) return '';
  const raw = String(dateInput).trim();
  const d = /^\d{4}-\d{2}-\d{2}$/.test(raw) ? new Date(`${raw}T12:00:00`) : new Date(raw);
  if (Number.isNaN(d.getTime())) return raw;
  try {
    if (state.lang === 'fr') {
      return new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short' }).format(d);
    }
    return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' }).format(d);
  } catch {
    return raw;
  }
}

function getDisplayUserName() {
  const fromDb = state.dbProfile && state.dbProfile.full_name && state.dbProfile.full_name.trim();
  if (fromDb) return fromDb;
  const fromLocal = state.profile && state.profile.name && state.profile.name.trim();
  if (fromLocal) return fromLocal;
  const email = (state.user && state.user.email) || '';
  return email ? email.split('@')[0] : '';
}

function getActiveLocationContext() {
  const r = state.activeRoute || {};
  const d = state.activeDepot || {};
  return {
    city: (r.default_city || d.city || '').trim(),
    postalCode: (r.default_postal_code || d.default_postal_code || '').trim(),
    country: (d.country || 'France').trim(),
  };
}

function getDepotNavSettings() {
  const ds = (state.activeDepot && state.activeDepot.settings) || {};
  return {
    mapTurnsWithMe: ds.map_turns_enabled !== false,
    autoAdvance: ds.auto_advance_enabled !== false,
    autoAdvanceRadiusM: Number(ds.auto_advance_radius_m) || 38,
    offRouteRefetchM: Number(ds.off_route_refetch_m) || 45,
    spokenArrivals: Boolean(state.riding.spokenArrivals),
    lang: state.lang,
  };
}

function formatDuration(ms) {
  const sec = Math.max(0, Math.floor(ms / 1000));
  const h = String(Math.floor(sec / 3600)).padStart(2, '0');
  const m = String(Math.floor((sec % 3600) / 60)).padStart(2, '0');
  const s = String(sec % 60).padStart(2, '0');
  return `${h}:${m}:${s}`;
}

function saveProfile() {
  localStorage.setItem(LS.PROFILE, JSON.stringify(state.profile));
}

function saveRiding() {
  localStorage.setItem(LS.RIDING, JSON.stringify(state.riding));
}

function persistCurrentCache() {
  if (!state.activeRouteId) return;
  const prev = loadRouteCache(state.activeRouteId) || {};
  saveRouteCache(state.activeRouteId, {
    ...prev,
    route: state.activeRoute,
    depot: state.activeDepot,
    publications: state.publications,
    delegations: state.delegations,
    clients: state.clients,
    messages: state.messages,
    magBatches: state.magBatches,
    deliveryLogs: state.deliveryLogs,
    session: state.routeSession,
  });
}

/* ============================================================================
 * TOAST WITH 5-SECOND UNDO
 * ========================================================================== */
let toastTimer = null;
let pendingUndoCommit = null;
let pendingUndoRollback = null;

function flushPendingUndo() {
  if (pendingUndoCommit) {
    const fn = pendingUndoCommit;
    pendingUndoCommit = null;
    pendingUndoRollback = null;
    fn();
  }
}

function showToast(msg, undoOpts = null) {
  flushPendingUndo();
  clearTimeout(toastTimer);
  const el = document.getElementById('toast');
  const txt = document.getElementById('toastText');
  const btn = document.getElementById('toastUndoBtn');
  txt.textContent = msg;
  if (undoOpts) {
    btn.style.display = 'inline-block';
    btn.textContent = t().undo;
    pendingUndoCommit = undoOpts.onCommit;
    pendingUndoRollback = undoOpts.onUndo;
    el.classList.add('show');
    toastTimer = setTimeout(() => {
      el.classList.remove('show');
      flushPendingUndo();
    }, 4000);
  } else {
    btn.style.display = 'none';
    el.classList.add('show');
    toastTimer = setTimeout(() => el.classList.remove('show'), 2500);
  }
}

document.getElementById('toastUndoBtn').addEventListener('click', () => {
  clearTimeout(toastTimer);
  const rb = pendingUndoRollback;
  pendingUndoCommit = null;
  pendingUndoRollback = null;
  document.getElementById('toast').classList.remove('show');
  if (rb) {
    navigator.vibrate?.(25);
    rb();
    showToast(t().undone);
  }
});

window.addEventListener('beforeunload', flushPendingUndo);

/* ============================================================================
 * PUBLICATION & PER-DAY FILTERING
 * ========================================================================== */
function parseDaysMask(daysStr) {
  const raw = String(daysStr || 'LMMJVSD').trim();
  if (!raw) return [true, true, true, true, true, true, true];
  const up = raw.toUpperCase();
  if (/MA|ME|M1|M2|LU|JE|VE|SA|DI/.test(up)) {
    return [
      /LU|\bL\b/.test(up),
      /MA|M1/.test(up),
      /ME|M2/.test(up),
      /JE|\bJ\b/.test(up),
      /VE|\bV\b/.test(up),
      /SA|\bS\b/.test(up),
      /DI|\bD\b/.test(up),
    ];
  }
  if (up.length === 7 && /^[LMMJVSD\-_. ]{7}$/.test(up)) {
    return [up[0] === 'L', up[1] === 'M', up[2] === 'M', up[3] === 'J', up[4] === 'V', up[5] === 'S', up[6] === 'D'];
  }
  const mCount = (up.match(/M/g) || []).length;
  // Single 'M' without 'L' (e.g. "M", "MJ", "MV", "MD") is typically Wednesday in French press lists
  const tue = mCount >= 2 || (mCount === 1 && up.includes('L'));
  const wed = mCount >= 2 || (mCount === 1 && !up.includes('L'));
  return [up.includes('L'), tue, wed, up.includes('J'), up.includes('V'), up.includes('S'), up.includes('D')];
}

function encodeDaysMask(mask) {
  const letters = ['L', 'M', 'M', 'J', 'V', 'S', 'D'];
  return letters.map((ch, i) => (mask[i] ? ch : '_')).join('');
}

function getClientMagArray(client) {
  if (Array.isArray(client.magazines)) return client.magazines;
  return formatMagazinesForDb(client.magazines);
}

function canonicalPubLabel(name) {
  const pub = findPublicationByName(name);
  return pub ? pub.name : String(name || '').trim();
}

function getPubClass(name) {
  return 'pub-dynamic';
}

function isErActiveOnDay(client, dayIdx) {
  return Number(client.er_qty) > 0 && parseDaysMask(client.days)[dayIdx];
}

function isMondeActiveOnDay(client, dayIdx) {
  if (!(Number(client.monde_qty) > 0)) return false;
  const mDays = String(client.monde_days || '').trim();
  return parseDaysMask(mDays || client.days)[dayIdx];
}

function getMagBatchRow(batchType) {
  const matches = state.magBatches.filter((b) => b.batch_type === batchType);
  if (!matches.length) return null;
  const active = matches.find((b) => b.status === 'postponed' || b.status === 'pending');
  return active || matches[matches.length - 1];
}

function isMagBatchActiveOnDay(batchType, dayIdx) {
  const row = getMagBatchRow(batchType);
  const targetShort = I18N.en.daysShort[dayIdx].toLowerCase();
  if (row) {
    if (row.status === 'postponed') return false;
    if (row.assigned_day && String(row.assigned_day).trim()) {
      return String(row.assigned_day).trim().toLowerCase() === targetShort;
    }
  }
  return targetShort === batchType;
}

function parseMagDayTokens(rawDay) {
  const raw = String(rawDay || '').trim().toLowerCase();
  if (!raw) return [];
  return Array.from(
    new Set(
      raw
        .split(/[\s,;/]+/)
        .map((s) => s.trim().slice(0, 3))
        .filter(Boolean)
    )
  );
}

function getMagItemDays(mag, client) {
  const itemTokens = parseMagDayTokens(mag && mag.day);
  if (itemTokens.length) return itemTokens;

  const clientTokens = parseMagDayTokens(client && client.mag_day);
  if (clientTokens.length === 1) return clientTokens;

  const defRaw = getDefaultMagDayForName(mag && mag.name);
  const defTokens = parseMagDayTokens(defRaw);
  if (defTokens.length) {
    if (!clientTokens.length) return defTokens;
    const matched = defTokens.filter((d) => clientTokens.includes(d));
    if (matched.length) return matched;
  }
  return clientTokens;
}

function isMagItemActiveOnDay(mag, client, dayIdx, batchFilter = null) {
  const days = getMagItemDays(mag, client);
  if (batchFilter) {
    return days.includes(String(batchFilter).trim().toLowerCase());
  }
  if (!days.length) return parseDaysMask(client.days)[dayIdx];
  const targetShort = I18N.en.daysShort[dayIdx].toLowerCase();
  return days.some((k) =>
    k === 'mon' || k === 'thu' ? isMagBatchActiveOnDay(k, dayIdx) : k === targetShort
  );
}

function getActiveMagsForDay(client, dayIdx, batchFilter = null) {
  const mags = getClientMagArray(client);
  if (!mags.length) return [];
  return mags.filter((m) => isMagItemActiveOnDay(m, client, dayIdx, batchFilter));
}

function isMagActiveOnDay(client, dayIdx, batchFilter = null) {
  return getActiveMagsForDay(client, dayIdx, batchFilter).length > 0;
}

function isClientActiveOnDay(client, dayIdx) {
  return isErActiveOnDay(client, dayIdx) || isMondeActiveOnDay(client, dayIdx) || isMagActiveOnDay(client, dayIdx, null);
}

function getClientPills(client, dayIdx = state.selectedDay, batchFilter = state.activeBatchFilter) {
  const pills = [];
  const showPapers = !batchFilter;
  if (showPapers && isErActiveOnDay(client, dayIdx)) {
    const isIci = Boolean(client.er_edition && client.er_edition.trim());
    pills.push({
      key: isIci ? 'ici' : 'er',
      label: isIci ? client.er_edition.trim() : "L'Est Républicain",
      qty: Number(client.er_qty),
      cls: isIci ? 'pub-ici' : 'pub-er',
    });
  }
  if (showPapers && isMondeActiveOnDay(client, dayIdx)) {
    pills.push({ key: 'monde', label: 'Le Monde', qty: Number(client.monde_qty), cls: 'pub-monde' });
  }
  getActiveMagsForDay(client, dayIdx, batchFilter).forEach((m) => {
    const label = canonicalPubLabel(m.name);
    pills.push({ key: label, label, qty: Number(m.qty) || 1, cls: getPubClass(label) });
  });
  return pills;
}

function clientMatchesPubFilter(client, pubKey, dayIdx) {
  if (!pubKey || pubKey === 'all') return true;
  if (pubKey === 'monde') return isMondeActiveOnDay(client, dayIdx);
  if (pubKey === 'mags') return isMagActiveOnDay(client, dayIdx, null);
  const pills = getClientPills(client, dayIdx, null);
  return pills.some((p) => p.key === pubKey || p.label === pubKey);
}

function renderPubPillHtml(label, qty, cls) {
  const multi = Number(qty) >= 2 ? 'multi' : '';
  const color = getPubColor(label);
  return `<span class="pub-pill ${cls || ''}" style="--pub-c:${color};"><span class="pub-dot"></span><span>${escapeHtml(label)}</span><span class="pub-qty ${multi}">${qty}</span></span>`;
}

/* ============================================================================
 * DELIVERY STATUS PER CLIENT (INDEPENDENT EVEN INSIDE SAME BUILDING!)
 * ========================================================================== */
function getClientTodayLog(clientId) {
  const logs = state.deliveryLogs.filter((l) => l.client_id === clientId);
  return logs.length ? logs[logs.length - 1] : null;
}

function getClientTodayStatus(clientId) {
  const log = getClientTodayLog(clientId);
  if (!log) return 'todo';
  return log.issue_type === 'delivered' ? 'delivered' : 'missed';
}

function getMissedClientsToday() {
  const todayIds = new Set(getClientsForDay(getTodayIndex()).map((c) => c.id));
  const latestByClient = new Map();
  state.deliveryLogs.forEach((l) => {
    if (todayIds.has(l.client_id)) latestByClient.set(l.client_id, l);
  });
  return Array.from(latestByClient.values()).filter((l) => l.issue_type !== 'delivered');
}

function getDeliveredCountToday() {
  const todayIds = new Set(getClientsForDay(getTodayIndex()).map((c) => c.id));
  const latestByClient = new Map();
  state.deliveryLogs.forEach((l) => {
    if (todayIds.has(l.client_id)) latestByClient.set(l.client_id, l);
  });
  return Array.from(latestByClient.values()).filter((l) => l.issue_type === 'delivered').length;
}

/* ============================================================================
 * NAVIGATE CONTROLLER INSTANCE
 * ========================================================================== */
const navCtrl = new NavigateController({
  getGroups: () => groupClientsByBuilding(getClientsForDay(getTodayIndex())),
  getClientStatus: (id) => getClientTodayStatus(id),
  hasMagToday: (c) => isMagActiveOnDay(c, getTodayIndex(), null),
  getSettings: () => getDepotNavSettings(),
  onSelectIndex: (idx) => {
    state.navActiveIdx = idx;
    saveTodayNavIdx(idx);
    renderNavCarouselOnly();
    renderNavHudOnly();
  },
  onAutoAdvance: (targetIdx) => {
    if (targetIdx === state.navActiveIdx + 1) {
      animateCarouselStep(1, { isAuto: true });
    } else if (targetIdx === state.navActiveIdx - 1) {
      animateCarouselStep(-1, { isAuto: true });
    } else {
      navCtrl.focusBuilding(targetIdx, true);
      state.navActiveIdx = targetIdx;
      saveTodayNavIdx(targetIdx);
      renderNavCarouselOnly();
      renderNavHudOnly();
    }
  },
  onSpeak: (group) => {
    if (!('speechSynthesis' in window)) return;
    const addr = [group.number, group.street].filter(Boolean).join(' ');
    const names = group.clients.map((c) => c.name).join(', ');
    const u = new SpeechSynthesisUtterance(`${addr}. ${names}`);
    u.lang = state.lang === 'fr' ? 'fr-FR' : 'en-US';
    try {
      window.speechSynthesis.cancel();
      window.speechSynthesis.speak(u);
    } catch {}
  },
  onUpdateHud: (hud) => {
    state.navHud = hud;
    renderNavHudOnly();
  },
  onMapInteracting: (isHidden) => {
    const stage = document.querySelector('.nav-stage');
    if (stage) stage.classList.toggle('map-interacting', Boolean(isHidden));
  },
});
window.__navCtrl = navCtrl;

let geocodeBgRunning = false;
async function geocodeMissingBuildings() {
  if (geocodeBgRunning || !navigator.onLine || !state.activeRouteId) return;
  // Prioritize today's scheduled stops first, then geocode all remaining active buildings (Mon/Thu/Sun)
  const todayGroups = groupClientsByBuilding(getClientsForDay(getTodayIndex()));
  const allActiveGroups = groupClientsByBuilding(
    state.clients.filter((c) => c.status === 'active').sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0))
  );
  const seenKeys = new Set();
  const missing = [];
  for (const g of [...todayGroups, ...allActiveGroups]) {
    if (seenKeys.has(g.key)) continue;
    seenKeys.add(g.key);
    if ((g.lat == null || g.lng == null) && g.street) missing.push(g);
  }
  if (!missing.length) return;
  geocodeBgRunning = true;
  let updatedAny = false;
  try {
    for (let i = 0; i < missing.length; i++) {
      if (!navigator.onLine) break;
      const g = missing[i];
      const geo = await geocodeAddress(g.number, g.street, getActiveLocationContext());
      if (geo && Number.isFinite(geo.lat) && Number.isFinite(geo.lng)) {
        const ids = g.clients.map((c) => c.id);
        state.clients.forEach((c) => {
          if (ids.includes(c.id)) {
            c.lat = geo.lat;
            c.lng = geo.lng;
          }
        });
        updatedAny = true;
        sb.from('clients').update({ lat: geo.lat, lng: geo.lng }).in('id', ids).then(() => {});
        if (state.activeTab === 'navigate' && (i % 5 === 0 || i === missing.length - 1)) {
          navCtrl.renderPins();
          renderNavHudOnly();
        }
      }
      await new Promise((r) => setTimeout(r, 110));
    }
    if (updatedAny) {
      persistCurrentCache();
      if (state.activeTab === 'navigate') {
        navCtrl.renderPins();
        navCtrl.focusBuilding(state.navActiveIdx, false);
        renderNavHudOnly();
      }
    }
  } finally {
    geocodeBgRunning = false;
  }
}

/* ============================================================================
 * LIVE ROUTE TIMER (updates every second on Home when session active)
 * ========================================================================== */
let timerInterval = null;
function startTimerLoop() {
  if (timerInterval) clearInterval(timerInterval);
  timerInterval = setInterval(() => {
    const el = document.getElementById('liveRouteTimer');
    if (!el || !state.routeSession || state.routeSession.finished_at) return;
    const elapsed = Date.now() - new Date(state.routeSession.started_at).getTime();
    el.textContent = formatDuration(elapsed);
  }, 1000);
}

/* ============================================================================
 * QUERIES & HELPERS
 * ========================================================================== */
function getClientsForDay(dayIdx) {
  return state.clients
    .filter((c) => c.status === 'active')
    .filter((c) => isClientActiveOnDay(c, dayIdx))
    .sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0));
}

function getVisibleClientsList() {
  const q = normalizeStr(state.search);
  return state.clients
    .filter((c) => c.status === 'active')
    .filter((c) => {
      if (state.activeBatchFilter) return isMagActiveOnDay(c, state.selectedDay, state.activeBatchFilter);
      return isClientActiveOnDay(c, state.selectedDay);
    })
    .filter((c) => clientMatchesPubFilter(c, state.pubFilter, state.selectedDay))
    .filter((c) => {
      if (!q) return true;
      const hay = normalizeStr(`${c.number} ${c.street} ${c.name} ${formatMagazinesToString(c.magazines)} ${c.er_edition} ${c.note}`);
      return hay.includes(q);
    })
    .sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0));
}

function getNewClients() {
  return state.clients.filter((c) => c.status === 'new');
}

function computeBagRows(clients, dayIdx = getTodayIndex()) {
  const totals = { er: 0, ici: 0, monde: 0 };
  const baseline = (state.activeRoute && state.activeRoute.mairie_baseline) || 18;
  const mairieCount = state.activeRoute ? state.activeRoute.mairie_count : null;
  let mairieDeltaApplied = false;

  clients.forEach((c) => {
    if (isErActiveOnDay(c, dayIdx)) {
      let qty = Number(c.er_qty) || 0;
      if (!mairieDeltaApplied && mairieCount !== null && mairieCount !== baseline && /mairie/i.test(c.name || '')) {
        qty = Math.max(0, qty + (mairieCount - baseline));
        mairieDeltaApplied = true;
      }
      if (qty > 0) {
        if (c.er_edition && c.er_edition.trim()) totals.ici += qty;
        else totals.er += qty;
      }
    }
    if (isMondeActiveOnDay(c, dayIdx)) totals.monde += Number(c.monde_qty) || 0;
    getActiveMagsForDay(c, dayIdx, null).forEach((m) => {
      const label = canonicalPubLabel(m.name);
      totals[label] = (totals[label] || 0) + (Number(m.qty) || 1);
    });
  });

  const rows = [];
  const seenKeys = new Set();
  const pubs = getAllPublications();

  // Map DB publications in configured sort_order
  pubs.forEach((pub) => {
    const pn = normalizeStr(pub.name);
    let key = pub.name;
    if (pub.type === 'daily') {
      if (pn.includes('est republicain')) key = 'er';
      else if (pn.includes('ici')) key = 'ici';
      else if (pn.includes('monde')) key = 'monde';
    }
    if (key === 'ici' && !(totals.ici > 0)) return;
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    rows.push({
      key,
      label: pub.name,
      cls: 'pub-dynamic',
      color: pub.color || FALLBACK_PUB_COLOR,
      qty: totals[key] || 0,
    });
  });

  // Include any publication counts not yet in DB publications (e.g., offline before first sync)
  Object.entries(totals).forEach(([key, qty]) => {
    if (!qty || seenKeys.has(key)) return;
    seenKeys.add(key);
    const label =
      key === 'er' ? "L'Est Républicain" : key === 'ici' ? 'ici Besançon' : key === 'monde' ? 'Le Monde' : key;
    rows.push({
      key,
      label,
      cls: 'pub-dynamic',
      color: getPubColor(label),
      qty,
    });
  });

  return rows;
}

function getDayPublicationFilters(dayIdx) {
  const dayClients = getClientsForDay(dayIdx);
  return computeBagRows(dayClients, dayIdx).filter((r) => r.qty > 0 && r.key !== 'er');
}

function formatAddress(c) {
  return [c.number, c.street].filter(Boolean).join(' ').trim() || c.street || '—';
}

function buildMapsUrl(c) {
  const loc = getActiveLocationContext();
  const q = encodeURIComponent([formatAddress(c), loc.postalCode, loc.city, loc.country].filter(Boolean).join(' '));
  return isIOS ? `maps://?q=${q}` : `https://www.google.com/maps/search/?api=1&query=${q}`;
}

function cleanDoorCode(code) {
  const s = String(code || '').trim();
  return s ? (s.startsWith('#') ? s : '#' + s) : '';
}

function getUnreadMessagesCount() {
  const seen = new Set(loadJson(LS.SEEN_MSGS, []));
  return state.messages.filter((m) => !seen.has(m.id)).length;
}

function markAllMessagesSeen() {
  localStorage.setItem(LS.SEEN_MSGS, JSON.stringify(state.messages.map((m) => m.id)));
}

/* ============================================================================
 * SYNC & BOOTSTRAP
 * ========================================================================== */
async function loadActiveRoute(forceFull = false, silent = false) {
  if (!state.activeRouteId) return;

  // Instant cache render before network
  const cached = loadRouteCache(state.activeRouteId);
  if (cached && !forceFull) {
    state.activeRoute = cached.route || state.activeRoute;
    state.activeDepot = cached.depot || state.activeDepot;
    state.publications = cached.publications || state.publications;
    state.delegations = cached.delegations || state.delegations;
    state.clients = cached.clients || [];
    state.messages = cached.messages || [];
    state.magBatches = cached.magBatches || [];
    state.deliveryLogs = cached.deliveryLogs || [];
    state.routeSession = cached.session || null;
    if (cached.last_synced_at) state.lastSyncedAtIso = cached.last_synced_at;
    render(false);
  }

  state.syncing = true;
  renderNavAndHeader();

  try {
    const res = await syncRouteData(state.activeRouteId, { forceFull });
    state.activeRoute = res.route;
    state.activeDepot = res.depot || state.activeDepot;
    state.publications = res.publications || state.publications;
    state.delegations = res.delegations || [];
    state.clients = res.clients;
    state.messages = res.messages;
    state.magBatches = res.magBatches;
    state.deliveryLogs = res.deliveryLogs;
    state.routeSession = res.session;
    state.lastSyncedAtIso = res.last_synced_at || new Date().toISOString();
    if (!silent) showToast(t().synced);
  } catch (err) {
    console.warn('Sync error:', err);
    if (!silent) showToast(t().syncFailed);
  } finally {
    state.syncing = false;
    render(false);
  }
}

async function onSignedIn(session) {
  state.session = session;
  state.user = session.user;
  state.initError = null;
  try {
    const [dbProf] = await Promise.all([fetchCurrentProfile(session.user.id), claimPendingInvites()]);
    if (dbProf) {
      state.dbProfile = dbProf;
      if (dbProf.full_name && dbProf.full_name.trim()) {
        state.profile.name = dbProf.full_name.trim();
        saveProfile();
      }
    } else if (!state.profile.name && session.user.email) {
      state.profile.name = session.user.email.split('@')[0];
    }

    state.routes = await fetchUserRoutes();

    if (state.routes.length) {
      const match = state.routes.find((r) => r.id === state.activeRouteId);
      state.activeRoute = match || state.routes[0];
      state.activeRouteId = state.activeRoute.id;
      localStorage.setItem(LS.ACTIVE_ROUTE, state.activeRouteId);
      await loadActiveRoute(false, true);
    } else {
      state.activeRoute = null;
      state.activeRouteId = null;
      state.activeTab = 'settings';
      render(true);
    }
    startTimerLoop();
  } catch (err) {
    console.error('Post-login initialization failed:', err);
    const msg =
      (err && (err.message || err.error_description || err.details || err.hint)) ||
      (typeof err === 'string' ? err : 'Could not load your routes. Check your connection or permissions.');
    state.initError = msg;
    render(true);
  }
}

/* ============================================================================
 * TAB NAVIGATION + ANDROID BACK BUTTON
 * ========================================================================== */
function setTab(tab, opts = {}, fromPopState = false) {
  const prevTab = state.activeTab;
  const changed = prevTab !== tab;
  if (prevTab === 'navigate' && tab !== 'navigate') {
    navCtrl.unmount();
  }
  state.activeTab = tab;
  if (opts.batchFilter !== undefined) state.activeBatchFilter = opts.batchFilter;
  if (opts.day !== undefined) state.selectedDay = opts.day;

  document.body.classList.toggle('nav-mode', tab === 'navigate');

  if (tab === 'messages') {
    state.seenBeforeMessages = new Set(loadJson(LS.SEEN_MSGS, []));
    markAllMessagesSeen();
  }

  if (changed && !fromPopState) {
    try {
      history.pushState({ tab, batchFilter: state.activeBatchFilter }, '');
    } catch {}
  }

  document.getElementById('bottomNav').classList.remove('nav-hidden');
  render(changed);
  if (changed && tab !== 'navigate') window.scrollTo({ top: 0, behavior: 'instant' });
}

window.addEventListener('popstate', (e) => {
  const openModalEl = document.querySelector('.modal-backdrop.open');
  if (openModalEl) {
    openModalEl.classList.remove('open');
    return;
  }
  const targetTab = (e.state && e.state.tab) || 'home';
  const batchFilter = e.state ? e.state.batchFilter : null;
  if (targetTab !== state.activeTab) setTab(targetTab, { batchFilter }, true);
});

/* ============================================================================
 * RENDERING
 * ========================================================================== */
function renderNavAndHeader() {
  const header = document.getElementById('appHeader');
  const bottomWrap = document.getElementById('bottomNavWrap');

  if (!state.session) {
    header.style.display = 'none';
    bottomWrap.style.display = 'none';
    return;
  }
  header.style.display = 'block';
  bottomWrap.style.display = 'flex';

  const dot = document.getElementById('syncDot');
  dot.className = 'sync-dot';
  if (state.syncing) dot.classList.add('syncing');
  else if (!navigator.onLine) dot.classList.add('offline');

  const qCount = loadOfflineQueue().length;
  const qBadge = document.getElementById('queueBadge');
  qBadge.style.display = qCount > 0 ? 'flex' : 'none';
  qBadge.textContent = String(qCount);

  const avatarEl = document.getElementById('headerAvatar');
  if (isSafeDataImage(state.profile.photo)) {
    avatarEl.src = state.profile.photo;
    avatarEl.style.display = 'block';
  } else {
    avatarEl.style.display = 'none';
  }

  const titleEl = document.getElementById('headerTitle');
  const switcher = document.getElementById('routeSwitcher');
  if (state.routes.length > 1) {
    titleEl.style.display = 'none';
    switcher.style.display = 'inline-block';
    switcher.innerHTML = state.routes
      .map((r) => `<option value="${escapeHtml(r.id)}" ${r.id === state.activeRouteId ? 'selected' : ''}>${escapeHtml(r.name)}</option>`)
      .join('');
  } else {
    switcher.style.display = 'none';
    titleEl.style.display = 'inline';
    titleEl.textContent = (state.activeRoute && state.activeRoute.name) || 'MaTournée';
  }

  const userNameEl = document.getElementById('headerUserName');
  if (userNameEl) {
    const displayName = getDisplayUserName();
    userNameEl.textContent = displayName;
    userNameEl.style.display = displayName ? 'block' : 'none';
  }

  document.getElementById('navLabelHome').textContent = t().nav.home;
  document.getElementById('navLabelNavigate').textContent = t().nav.navigate;
  document.getElementById('navLabelClients').textContent = t().nav.clients;
  document.getElementById('navLabelMags').textContent = t().nav.mags;
  document.getElementById('navLabelSettings').textContent = t().nav.settings;

  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === state.activeTab);
  });

  const unread = getUnreadMessagesCount();
  const headerMsgBadge = document.getElementById('headerMsgsBadge');
  if (headerMsgBadge) {
    headerMsgBadge.style.display = unread > 0 ? 'flex' : 'none';
    headerMsgBadge.textContent = String(unread);
  }
  const bellBtn = document.getElementById('messagesBellBtn');
  if (bellBtn) bellBtn.classList.toggle('active', state.activeTab === 'messages');

  const pendingMags = state.magBatches.filter((m) => m.status !== 'delivered').length;
  const magBadge = document.getElementById('navMagsBadge');
  magBadge.style.display = pendingMags > 0 ? 'flex' : 'none';
  magBadge.textContent = String(pendingMags);

  const isClients = state.activeTab === 'clients';
  const showWake = isClients || state.activeTab === 'navigate';
  document.getElementById('wakeLockBtn').style.display = showWake ? 'inline-flex' : 'none';
  document.getElementById('wakeLockBtn').classList.toggle('wake-on', state.wakeLockEnabled);
  document.getElementById('addClientBtn').style.display = isClients && state.activeRoute ? 'inline-flex' : 'none';
  document.getElementById('editModeBtn').style.display = isClients && state.activeRoute ? 'inline-flex' : 'none';
  document.getElementById('editModeBtn').classList.toggle('active', state.editMode);
}

function render(animate = false) {
  renderNavAndHeader();
  const main = document.getElementById('appMain');

  if (!state.session) {
    main.innerHTML = renderAuthView();
    bindAuthEvents();
    return;
  }

  if (state.initError) {
    main.innerHTML = renderInitErrorView();
    return;
  }

  if (!state.activeRoute && state.activeTab !== 'settings') {
    main.innerHTML = renderNoRouteView();
    return;
  }

  if (state.activeTab === 'navigate') {
    main.innerHTML = renderNavigateShell();
    const mapEl = document.getElementById('navMap');
    if (mapEl) navCtrl.mount(mapEl, state.navActiveIdx);
    renderNavHudOnly();
    renderNavCarouselOnly();
    geocodeMissingBuildings();
    return;
  }

  let bodyHtml = '';
  if (state.activeTab === 'home') bodyHtml = renderHomeView(animate);
  else if (state.activeTab === 'clients') bodyHtml = renderClientsView(animate);
  else if (state.activeTab === 'mags') bodyHtml = renderMagsView();
  else if (state.activeTab === 'messages') bodyHtml = renderMessagesView();
  else if (state.activeTab === 'settings') bodyHtml = renderSettingsView();

  main.innerHTML = `<div class="${animate ? 'view-enter' : ''}">${bodyHtml}</div>`;

  if (state.activeTab === 'clients') {
    const si = document.getElementById('searchInput');
    if (si) {
      si.value = state.search;
      si.addEventListener('input', (e) => {
        state.search = e.target.value;
        renderClientsDynamicOnly();
      });
    }
    const sc = document.getElementById('searchClear');
    if (sc) {
      sc.classList.toggle('visible', Boolean(state.search));
      sc.addEventListener('click', () => {
        state.search = '';
        if (si) si.value = '';
        renderClientsDynamicOnly();
      });
    }
  }

  if (state.activeTab === 'settings') {
    const fileInp = document.getElementById('profilePhotoInput');
    if (fileInp) fileInp.addEventListener('change', handleProfilePhotoPick);
  }
}

/* --- AUTH VIEW --- */
function renderAuthView() {
  return `
    <div class="auth-screen">
      <div class="auth-card view-enter">
        <img src="./icons/icon.svg" class="auth-logo" alt="Tournée Boucle" />
        <h1 class="auth-title">Tournée Boucle</h1>
        <p class="auth-sub">Sign in to sync your routes, live map, and daily depot updates.</p>

        <button id="googleSignInBtn" class="google-btn pressable" type="button">
          <svg width="18" height="18" viewBox="0 0 24 24"><path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.5h6.5c-.3 1.5-1.1 2.8-2.4 3.6v3h3.9c2.3-2.1 3.5-5.2 3.5-8.8z"/><path fill="#34A853" d="M12 24c3.2 0 6-1.1 8-2.9l-3.9-3c-1.1.7-2.5 1.2-4.1 1.2-3.2 0-5.8-2.1-6.8-5H1.2v3.1C3.2 21.4 7.3 24 12 24z"/><path fill="#FBBC05" d="M5.2 14.3c-.2-.7-.4-1.5-.4-2.3s.1-1.6.4-2.3V6.6H1.2C.4 8.2 0 10 0 12s.4 3.8 1.2 5.4l4-3.1z"/><path fill="#EA4335" d="M12 4.8c1.8 0 3.3.6 4.6 1.8l3.4-3.4C18 1.2 15.2 0 12 0 7.3 0 3.2 2.6 1.2 6.6l4 3.1c1-2.9 3.6-4.9 6.8-4.9z"/></svg>
          <span>Continue with Google</span>
        </button>

        <div class="auth-divider">or</div>

        <label class="field-label" for="magicEmailInput">Email Magic Link</label>
        <input id="magicEmailInput" class="text-input" type="email" autocomplete="email" placeholder="you@example.com" />
        <div class="sheet-footer">
          <button id="magicLinkBtn" class="btn primary pressable" type="button">Send Magic Link</button>
        </div>
        <div id="authStatusBox"></div>
      </div>
    </div>
  `;
}

function bindAuthEvents() {
  const gBtn = document.getElementById('googleSignInBtn');
  const mBtn = document.getElementById('magicLinkBtn');
  const statusEl = document.getElementById('authStatusBox');

  if (gBtn) {
    gBtn.addEventListener('click', async () => {
      try {
        await signInWithGoogle();
      } catch (err) {
        statusEl.innerHTML = `<div class="auth-status error">${escapeHtml(err.message)}</div>`;
      }
    });
  }
  if (mBtn) {
    mBtn.addEventListener('click', async () => {
      const email = document.getElementById('magicEmailInput').value.trim();
      if (!email) return;
      mBtn.disabled = true;
      try {
        await signInWithMagicLink(email);
        statusEl.innerHTML = `<div class="auth-status">Check your inbox (${escapeHtml(email)}) for the sign-in link!</div>`;
      } catch (err) {
        statusEl.innerHTML = `<div class="auth-status error">${escapeHtml(err.message)}</div>`;
      } finally {
        mBtn.disabled = false;
      }
    });
  }
}

function renderInitErrorView() {
  return `
    <div class="dash-card" style="text-align:center;padding:28px 18px;border-color:rgba(239,68,68,0.45);">
      <h2 class="sheet-title" style="color:#FCA5A5;">Could not load your account</h2>
      <p class="sheet-sub" style="margin-top:8px;word-break:break-word;">${escapeHtml(state.initError)}</p>
      <div class="sheet-footer" style="justify-content:center;gap:10px;margin-top:16px;">
        <button class="btn primary pressable" data-retry-init="1" type="button">Retry</button>
        <button id="signOutBtn" class="btn secondary pressable" type="button">Sign Out</button>
      </div>
    </div>
  `;
}

function renderNoRouteView() {
  return `
    <div class="dash-card" style="text-align:center;padding:28px 18px;">
      <h2 class="sheet-title">Welcome! Let’s create your route</h2>
      <p class="sheet-sub">Create your first delivery route in Settings, or ask a route owner to invite your email (${escapeHtml(state.user.email)}).</p>
      <button class="btn primary pressable" data-goto-settings="1">Go to Route Setup</button>
    </div>
  `;
}

function getTomorrowIso() {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function renderBagListHtml(bagRows) {
  const nonZero = bagRows.filter((r) => r.qty > 0);
  if (!nonZero.length) {
    return `<div style="font-size:13px;color:var(--text-muted);padding:6px 2px;">${escapeHtml(t().noPubsScheduled)}</div>`;
  }
  return nonZero
    .map(
      (r) => `
        <div class="bag-row ${r.cls || ''}" style="--pub-c:${r.color || getPubColor(r.label)};">
          <span class="bag-left">
            <span class="bag-dot"></span>
            <span class="bag-name">${escapeHtml(r.label)}</span>
          </span>
          <span class="bag-qty-box">${r.qty}</span>
        </div>
      `
    )
    .join('');
}

/* --- 1. HOME VIEW --- */
function renderHomeView(animate) {
  const todayIdx = getTodayIndex();
  const cls = animate ? 'stagger-card' : '';
  const sess = state.routeSession;
  const lastSyncStr = state.lastSyncedAtIso ? formatTimeLocalized(state.lastSyncedAtIso) : '';
  const unreadCount = getUnreadMessagesCount();
  const unreadBannerHtml =
    unreadCount > 0
      ? `<button class="unread-alert-banner pressable" type="button" data-open-messages="1">
          <span>🔔 ${unreadCount} ${state.lang === 'fr' ? (unreadCount > 1 ? 'nouveaux messages' : 'nouveau message') : unreadCount > 1 ? 'new messages' : 'new message'}</span>
          <span class="unread-cta">${state.lang === 'fr' ? 'Lire →' : 'Tap to read →'}</span>
        </button>`
      : '';

  if (sess && sess.finished_at) {
    const finTime = formatTimeLocalized(sess.finished_at);
    const durMs = sess.started_at ? Math.max(0, new Date(sess.finished_at).getTime() - new Date(sess.started_at).getTime()) : 0;
    const durStr = formatDuration(durMs);
    const missedLogs = getMissedClientsToday();
    const missedCount = missedLogs.length || sess.stops_missed || 0;
    const completedCount = sess.stops_completed || 0;

    const tomorrowIdx = (todayIdx + 1) % 7;
    const tomorrowIsoStr = getTomorrowIso();
    const tomorrowClients = getClientsForDay(tomorrowIdx);
    const tomorrowBags = computeBagRows(tomorrowClients, tomorrowIdx);
    const tomorrowBagTotal = tomorrowBags.reduce((sum, r) => sum + (r.qty > 0 ? r.qty : 0), 0);
    const newCount = getNewClients().length;
    const hasTomorrowDispatch = state.messages.some((m) => String(m.msg_date || '') === tomorrowIsoStr);

    const missedInlineHtml =
      state.showDoneMissedList && missedLogs.length
        ? `<div class="done-missed-list">
            ${missedLogs
              .map((m) => {
                const c = state.clients.find((x) => x.id === m.client_id);
                return `<div class="done-missed-item"><strong>${escapeHtml(c ? formatAddress(c) : '')}</strong> · ${escapeHtml(c ? c.name : '')} <span style="color:#FCA5A5;">(${escapeHtml(m.reason || m.issue_type)})</span></div>`;
              })
              .join('')}
          </div>`
        : '';

    return `
      <div class="dash-grid">
        ${unreadBannerHtml}
        <section class="dash-card dash-completed ${cls}">
          <div class="dash-card-head">
            <span class="dash-card-title">${escapeHtml(t().daysFull[todayIdx])} · ${escapeHtml(formatShortDateLocalized(todayIso()))}</span>
            <button id="reopenSessionBtn" class="reopen-btn pressable" type="button">${escapeHtml(t().reopenBtn)}</button>
          </div>
          <div class="completed-badge-row">
            <div class="completed-check">
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
            </div>
            <div>
              <div class="completed-title">${escapeHtml(t().routeComplete)}</div>
              <div class="completed-sub">${escapeHtml(t().tourDoneAt(finTime))} · ${escapeHtml(t().durationWord)} ${durStr}</div>
            </div>
          </div>
          <div class="done-stats-row">
            <span class="done-stat-pill">${completedCount} ${escapeHtml(t().completedWord)}</span>
            <button id="toggleDoneMissedBtn" class="done-stat-pill ${missedCount > 0 ? 'has-missed pressable' : ''}" type="button" ${missedCount === 0 ? 'disabled' : ''}>
              ${missedCount} ${escapeHtml(t().missedWord)}${missedCount > 0 ? ' ▾' : ''}
            </button>
          </div>
          ${missedInlineHtml}
          <div class="last-synced">${escapeHtml(t().lastSynced(lastSyncStr))}</div>
        </section>

        <section class="dash-card ${cls}" style="${animate ? 'animation-delay:45ms' : ''}">
          <div class="dash-card-head">
            <span class="dash-card-title">${escapeHtml(t().tomorrowsPreview)}</span>
            <span class="preview-status-pill ${hasTomorrowDispatch ? 'updated' : 'base'}">${escapeHtml(hasTomorrowDispatch ? t().updatedPill : t().baseSchedule)}</span>
          </div>
          <div class="hero-day" style="font-size:21px;margin-bottom:4px;">${escapeHtml(t().daysFull[tomorrowIdx])} · ${escapeHtml(formatShortDateLocalized(tomorrowIsoStr))}</div>
          <div class="hero-stats" style="margin-bottom:10px;">
            <span>${escapeHtml(t().stopsCount(tomorrowClients.length))}</span>
            <span>·</span>
            <span>${tomorrowBagTotal} ${escapeHtml(t().totalWord)}</span>
            ${newCount > 0 ? `<span>·</span><span style="color:#86EFAC;font-weight:700;">${escapeHtml(t().newClientsAlert(newCount))}</span>` : ''}
          </div>
          <div class="bag-list">
            ${renderBagListHtml(tomorrowBags)}
          </div>
        </section>
      </div>
    `;
  }

  const todayClients = getClientsForDay(todayIdx);
  const bagRows = computeBagRows(todayClients, todayIdx);
  const bagTotal = bagRows.reduce((sum, r) => sum + (r.qty > 0 ? r.qty : 0), 0);
  const newCount = getNewClients().length;
  const totalStops = todayClients.length;
  const missedCount = getMissedClientsToday().length;
  const deliveredCount = getDeliveredCountToday();
  const passedStopsByNavIdx = groupClientsByBuilding(todayClients)
    .slice(0, state.navActiveIdx)
    .reduce((sum, g) => sum + g.clients.length, 0);
  const progressDone = Math.max(deliveredCount, passedStopsByNavIdx) + missedCount;
  const progressRatio = totalStops > 0 ? Math.max(0.06, Math.min(1, progressDone / totalStops)) : 0;

  const isRunning = Boolean(sess && sess.started_at && !sess.finished_at);
  const elapsedStr = isRunning ? formatDuration(Date.now() - new Date(sess.started_at).getTime()) : '00:00:00';
  const baseline = (state.activeRoute && state.activeRoute.mairie_baseline) || 18;
  const mairieCount = state.activeRoute ? state.activeRoute.mairie_count : null;

  return `
    <div class="dash-grid">
      ${unreadBannerHtml}
      <section class="dash-card dash-hero ${cls}" style="${animate ? 'animation-delay:0ms' : ''}">
        <div class="dash-card-head">
          <span class="dash-card-title">${escapeHtml(t().startTodaysRoute)}</span>
          ${
            isRunning
              ? `<span class="timer-controls">
                   <span class="timer-pill"><span>●</span><span id="liveRouteTimer">${elapsedStr}</span></span>
                   <button id="resetTimerBtn" class="reset-timer-btn pressable" type="button">${escapeHtml(t().resetBtn)}</button>
                 </span>`
              : `<span class="timer-pill idle">00:00:00</span>`
          }
        </div>
        <div class="hero-day">${escapeHtml(t().daysFull[todayIdx])} · ${escapeHtml(formatShortDateLocalized(todayIso()))}</div>
        <div class="hero-stats">
          <span>${escapeHtml(t().stopsCount(totalStops))}</span>
          <span>·</span>
          <span>${escapeHtml(t().missedTodayMeta(missedCount))}</span>
          ${newCount > 0 ? `<span>·</span><span style="color:#86EFAC;font-weight:700;">${escapeHtml(t().newClientsAlert(newCount))}</span>` : ''}
        </div>
        <div class="progress-track">
          <div class="progress-fill" style="transform:scaleX(${progressRatio});"></div>
        </div>
        <button class="start-route-btn pressable" data-start-route="1">
          <span>${escapeHtml(isRunning ? t().resumeRouteBtn : t().startRouteBtn)}</span>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14"/><path d="M12 5l7 7-7 7"/></svg>
        </button>
        <div class="last-synced">${escapeHtml(t().lastSynced(lastSyncStr))}</div>
      </section>

      <section class="dash-card ${cls}" style="${animate ? 'animation-delay:45ms' : ''}">
        <div class="dash-card-head">
          <span class="dash-card-title">${escapeHtml(t().morningBagCount)}</span>
          <span class="dash-card-meta">${bagTotal} ${escapeHtml(t().totalWord)}</span>
        </div>
        ${
          mairieCount !== null && mairieCount !== baseline
            ? `<div style="margin-bottom:10px;padding:7px 11px;border-radius:10px;background:rgba(245,158,11,0.16);border:1px solid rgba(245,158,11,0.45);color:#FDE68A;font-size:13px;font-weight:700;">⚠ ${escapeHtml(t().mairieNotice(mairieCount, baseline))}</div>`
            : ''
        }
        <div class="bag-list">
          ${renderBagListHtml(bagRows)}
        </div>
      </section>
    </div>
  `;
}

/* --- 2. NAVIGATE VIEW --- */
function getTurnArrowSvg(arrow) {
  if (arrow === 'left') {
    return `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M19 20v-7a4 4 0 0 0-4-4H5"/><polyline points="10 4 5 9 10 14"/></svg>`;
  }
  if (arrow === 'slight-left') {
    return `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M15 20v-5L7 7"/><polyline points="13 7 7 7 7 13"/></svg>`;
  }
  if (arrow === 'right') {
    return `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M5 20v-7a4 4 0 0 1 4-4h10"/><polyline points="14 4 19 9 14 14"/></svg>`;
  }
  if (arrow === 'slight-right') {
    return `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M9 20v-5l8-8"/><polyline points="11 7 17 7 17 13"/></svg>`;
  }
  if (arrow === 'uturn') {
    return `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M17 20V9a5 5 0 0 0-10 0v7"/><polyline points="3 12 7 16 11 12"/></svg>`;
  }
  if (arrow === 'arrive') {
    return `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg>`;
  }
  return `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20V4"/><polyline points="6 10 12 4 18 10"/></svg>`;
}

function formatCueDistance(meters) {
  if (meters >= 1000) return `${(meters / 1000).toFixed(1)} km`;
  return `${meters} m`;
}

function renderNavigateShell() {
  return `
    <div class="nav-stage">
      <div id="navMap" class="nav-map" data-map-canvas="1"></div>
      <div class="nav-top-overlay">
        <div id="navProgressBar" class="nav-progress-bar"></div>
        <div id="navTurnBanner" style="display:none;"></div>
      </div>
      <div id="navOfflineCompass" class="offline-compass" style="display:none;"></div>
      <button id="navRecenterBtn" class="map-recenter-pill pressable" type="button" style="display:none;" aria-label="${escapeHtml(t().recenter)}">${escapeHtml(t().recenter)}</button>
      <div id="navBottomCarousel" class="nav-bottom-carousel"></div>
    </div>
  `;
}

function renderNavHudOnly() {
  const bar = document.getElementById('navProgressBar');
  const turnBanner = document.getElementById('navTurnBanner');
  const recenterBtn = document.getElementById('navRecenterBtn');
  const compass = document.getElementById('navOfflineCompass');
  if (!bar) return;

  const todayClients = getClientsForDay(getTodayIndex());
  const groups = groupClientsByBuilding(todayClients);
  const passedStops = groups
    .slice(0, Math.min(state.navActiveIdx, groups.length))
    .reduce((sum, g) => sum + g.clients.length, 0);
  const remainingKm = computeRouteDistanceKm(groups.slice(Math.min(state.navActiveIdx, groups.length)));

  bar.innerHTML = `
    <span>${escapeHtml(t().navProgress(passedStops, todayClients.length, remainingKm))}</span>
    <button id="navStopsDrawerBtn" class="nav-stops-icon-btn pressable" type="button" aria-label="${escapeHtml(t().stopsTitle)}" title="${escapeHtml(t().stopsTitle)}">
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round"><path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/></svg>
    </button>
  `;

  if (recenterBtn) {
    recenterBtn.textContent = t().recenter;
    recenterBtn.style.display = state.navHud.showRecenter ? 'inline-flex' : 'none';
  }

  if (turnBanner) {
    const turn = state.navHud.turn;
    const activeGroup = groups[state.navActiveIdx] || null;
    if (turn && activeGroup && turn.stopKey === activeGroup.key && state.navHud.hasGps && !state.navHud.mapUnavailable) {
      turnBanner.style.display = 'flex';
      turnBanner.className = 'nav-turn-banner';
      turnBanner.innerHTML = `
        <span class="turn-arrow">${getTurnArrowSvg(turn.arrow)}</span>
        <span class="turn-main">
          <span class="turn-dist">${escapeHtml(formatCueDistance(turn.distanceMeters))}</span>
          <span class="turn-instr">${escapeHtml(turn.instruction)}</span>
        </span>
        <span class="turn-eta">
          <span class="turn-eta-min">${turn.etaMinutes} min</span>
          <span class="turn-eta-stop">${escapeHtml(t().stopWord)} ${state.navActiveIdx + 1}</span>
        </span>
      `;
    } else {
      turnBanner.style.display = 'none';
      turnBanner.innerHTML = '';
    }
  }

  if (compass) {
    if (state.navHud.mapUnavailable) {
      compass.style.display = 'flex';
      const distTxt = state.navHud.distanceMeters != null ? `${state.navHud.distanceMeters} m` : t().noGpsCoords;
      compass.innerHTML = `
        <div class="compass-arrow" style="transform:rotate(${state.navHud.bearing}deg);">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2l7 19-7-4-7 4 7-19z"/></svg>
        </div>
        <div>
          <div style="font-size:13px;font-weight:800;">${escapeHtml(t().offlineDirection)}</div>
          <div style="font-size:12px;color:var(--text-muted);">${escapeHtml(distTxt)}</div>
        </div>
      `;
    } else {
      compass.style.display = 'none';
    }
  }
}

let navCardResizeObserver = null;
let carouselAnimating = false;

function syncNavCardHeight() {
  const stage = document.querySelector('.nav-stage');
  const activeCard = document.getElementById('activeBldgCard');
  if (!stage || !activeCard) return;
  const h = Math.ceil(activeCard.getBoundingClientRect().height);
  if (h > 0) stage.style.setProperty('--nav-card-h', `${h}px`);
}

function observeNavCardHeight() {
  if (navCardResizeObserver) {
    navCardResizeObserver.disconnect();
    navCardResizeObserver = null;
  }
  const activeCard = document.getElementById('activeBldgCard');
  if (!activeCard) return;
  syncNavCardHeight();
  if ('ResizeObserver' in window) {
    navCardResizeObserver = new ResizeObserver(syncNavCardHeight);
    navCardResizeObserver.observe(activeCard);
  }
}

function renderFinishRouteCardHtml(totalGroups, isCurrent) {
  const todayClients = getClientsForDay(getTodayIndex());
  const missedCount = getMissedClientsToday().length;
  return `
    <div class="bldg-card finish-route-card" ${isCurrent ? 'id="activeBldgCard"' : ''}>
      <div class="bldg-nav-row">
        <button class="bldg-chev-btn pressable" ${isCurrent ? 'id="navPrevBldgBtn"' : ''} type="button" aria-label="Previous" ${totalGroups === 0 ? 'disabled' : ''}>‹</button>
        <button class="bldg-stop-trigger pressable" ${isCurrent ? 'id="navStopCounterBtn"' : ''} type="button">
          ${escapeHtml(t().endOfRoute(totalGroups))}
        </button>
        <button class="bldg-chev-btn pressable" ${isCurrent ? 'id="navNextBldgBtn"' : ''} type="button" aria-label="Next" disabled>›</button>
      </div>
      <div class="finish-route-body">
        <div class="finish-route-title">${escapeHtml(t().finishRoute)}</div>
        <div class="finish-route-sub">${escapeHtml(t().clientsTotal(todayClients.length))} · ${escapeHtml(t().missedTodayMeta(missedCount))}</div>
        <button class="bldg-finish-btn pressable" ${isCurrent ? 'id="navFinishRouteBtn"' : ''} type="button">${escapeHtml(t().finishRoute)}</button>
      </div>
    </div>
  `;
}

function renderSingleBldgCardHtml(g, idx, totalGroups, todayIdx, isCurrent) {
  if (idx === totalGroups) return renderFinishRouteCardHtml(totalGroups, isCurrent);
  if (!g) return `<div class="bldg-card-spacer"></div>`;
  const anyMag = g.clients.some((c) => isMagActiveOnDay(c, todayIdx, null));
  const anyMonde = g.clients.some((c) => isMondeActiveOnDay(c, todayIdx));
  const variant = anyMag && anyMonde ? 'card-monde-mag' : anyMag ? 'card-mag' : '';
  const door = cleanDoorCode(g.door_code);
  const mapsUrl = buildDirectionsUrl(g);
  const mapsSvg = `<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><polygon points="3 11 22 2 13 21 11 13 3 11"/></svg>`;

  const multiCls = g.clients.length > 1 ? 'multi-client' : '';
  return `
    <div class="bldg-card ${variant} ${multiCls}" ${isCurrent ? 'id="activeBldgCard"' : ''}>
      <div class="bldg-nav-row">
        <button class="bldg-chev-btn pressable" ${isCurrent ? 'id="navPrevBldgBtn"' : ''} type="button" aria-label="Previous" ${idx === 0 ? 'disabled' : ''}>‹</button>
        <button class="bldg-stop-trigger pressable" ${isCurrent ? 'id="navStopCounterBtn"' : ''} type="button">
          ${escapeHtml(t().stopCounter(idx + 1, totalGroups, g.clients.length))}
        </button>
        <button class="bldg-chev-btn pressable" ${isCurrent ? 'id="navNextBldgBtn"' : ''} type="button" aria-label="Next" ${idx >= totalGroups ? 'disabled' : ''}>›</button>
      </div>
      <div class="card-street-row">
        ${g.number ? `<span class="house-badge">${escapeHtml(g.number)}</span>` : ''}
        <span class="street-pill">${escapeHtml(g.street || '—')}</span>
        ${door ? `<span class="door-pill">${escapeHtml(door)}</span>` : ''}
      </div>
      ${g.clients
        .map((c) => {
          const st = getClientTodayStatus(c.id);
          const log = getClientTodayLog(c.id);
          const pills = getClientPills(c, todayIdx, null);
          const isBiz = BUSINESS_REGEX.test(normalizeStr(c.name));
          const personSvg = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1"><circle cx="12" cy="8" r="4"/><path d="M5 20c0-3.5 3.1-6 7-6s7 2.5 7 6"/></svg>`;
          const buildingSvg = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1"><rect x="4" y="3" width="16" height="18" rx="2"/><path d="M9 7h1M14 7h1M9 11h1M14 11h1M9 15h1M14 15h1M10 21v-3h4v3"/></svg>`;
          return `
            <div class="bldg-client-row">
              <div class="card-client-bar">
                <span class="client-identity">
                  <span class="client-icon">${isBiz ? buildingSvg : personSvg}</span>
                  <span class="client-name">${escapeHtml(c.name || '—')}</span>
                </span>
                ${st === 'missed' ? `<span class="missed-inline-pill">${escapeHtml((log && log.reason) || t().notDelivered)}</span>` : ''}
                ${c.note ? `<span class="inline-note-pill">${escapeHtml(c.note)}</span>` : ''}
              </div>
              <div class="pills-row">${pills.map((p) => renderPubPillHtml(p.label, p.qty, p.cls)).join('')}</div>
              <div class="bldg-client-actions">
                ${
                  st === 'missed'
                    ? `<button class="bldg-action-btn pressable" data-nav-unmiss="${escapeHtml(c.id)}" type="button">${escapeHtml(t().undoNotDelivered)}</button>`
                    : `<button class="bldg-action-btn missed pressable" data-nav-missed="${escapeHtml(c.id)}" type="button">${escapeHtml(t().notDelivered)}</button>`
                }
                <a class="bldg-maps-btn pressable" href="${mapsUrl}" target="_blank" rel="noopener noreferrer" aria-label="Google Maps" title="Google Maps">${mapsSvg}</a>
              </div>
            </div>
          `;
        })
        .join('')}
    </div>
  `;
}

function animateCarouselStep(delta, opts = {}) {
  if (carouselAnimating) return;
  const groups = groupClientsByBuilding(getClientsForDay(getTodayIndex()));
  const maxIdx = groups.length; // Final slot is the Finish Route card
  const nextIdx = state.navActiveIdx + delta;
  if (nextIdx < 0 || nextIdx > maxIdx) return;
  const track = document.getElementById('navCarouselTrack');
  const commit = () => {
    if (opts.isAuto) {
      navCtrl.focusBuilding(nextIdx, true);
      state.navActiveIdx = nextIdx;
      saveTodayNavIdx(nextIdx);
      renderNavCarouselOnly();
      renderNavHudOnly();
    } else {
      navCtrl.manualSelect(nextIdx);
    }
  };
  if (!track) {
    commit();
    return;
  }
  carouselAnimating = true;
  track.classList.add('is-animating');
  track.style.transition = 'transform 280ms cubic-bezier(0.22, 1, 0.36, 1)';
  track.style.transform = delta > 0 ? 'translate3d(-66.666667%, 0, 0)' : 'translate3d(0%, 0, 0)';
  setTimeout(() => {
    carouselAnimating = false;
    commit();
  }, 285);
}

function renderNavCarouselOnly() {
  const wrap = document.getElementById('navBottomCarousel');
  if (!wrap) return;
  const todayIdx = getTodayIndex();
  const groups = groupClientsByBuilding(getClientsForDay(todayIdx));

  if (!groups.length) {
    wrap.innerHTML = `<div class="bldg-card" id="activeBldgCard"><div class="empty-state" style="padding:16px;">${escapeHtml(t().noStops)}</div></div>`;
    observeNavCardHeight();
    return;
  }

  // Indices 0..groups.length-1 are stops; index groups.length is Finish Route card
  state.navActiveIdx = Math.max(0, Math.min(groups.length, state.navActiveIdx));
  const prevIdx = state.navActiveIdx - 1;
  const currIdx = state.navActiveIdx;
  const nextIdx = state.navActiveIdx + 1;
  const prevG = prevIdx >= 0 && prevIdx < groups.length ? groups[prevIdx] : null;
  const currG = currIdx < groups.length ? groups[currIdx] : null;
  const nextG = nextIdx < groups.length ? groups[nextIdx] : null;

  wrap.innerHTML = `
    <div id="navCarouselTrack" class="nav-carousel-track">
      <div class="nav-carousel-slot">${prevIdx >= 0 ? renderSingleBldgCardHtml(prevG, prevIdx, groups.length, todayIdx, false) : '<div class="bldg-card-spacer"></div>'}</div>
      <div class="nav-carousel-slot is-current">${renderSingleBldgCardHtml(currG, currIdx, groups.length, todayIdx, true)}</div>
      <div class="nav-carousel-slot">${nextIdx <= groups.length ? renderSingleBldgCardHtml(nextG, nextIdx, groups.length, todayIdx, false) : '<div class="bldg-card-spacer"></div>'}</div>
    </div>
  `;
  observeNavCardHeight();
}

/* --- 3. CLIENTS VIEW --- */
function renderClientsView(animate) {
  const dayPillsHtml = t()
    .daysShort.map(
      (label, idx) =>
        `<button class="day-pill pressable ${idx === state.selectedDay && !state.activeBatchFilter ? 'active' : ''}" data-day="${idx}">${label}</button>`
    )
    .join('');

  const dayPubs = getDayPublicationFilters(state.selectedDay);
  if (state.pubFilter !== 'all' && !dayPubs.some((p) => p.key === state.pubFilter)) {
    state.pubFilter = 'all';
  }

  const pubFilterHtml = [
    `<button class="filter-pill pressable ${state.pubFilter === 'all' ? 'active' : ''}" data-pub-filter="all" type="button">${escapeHtml(t().allFilter)}</button>`,
    ...dayPubs.map(
      (p) =>
        `<button class="filter-pill ${p.cls} pressable ${state.pubFilter === p.key ? 'active' : ''}" style="--pub-c:${p.color};" data-pub-filter="${escapeHtml(p.key)}" type="button"><span class="pub-dot"></span><span>${escapeHtml(p.label)}</span><span class="filter-pill-count">${p.qty}</span></button>`
    ),
  ].join('');

  const batchBarHtml = state.activeBatchFilter
    ? `<div class="batch-filter-bar">
        <span>${escapeHtml(state.activeBatchFilter === 'mon' ? 'Monday Magazines' : 'Thursday Magazines')}</span>
        <button class="small-btn pressable" id="exitBatchFilterBtn">${escapeHtml(t().exitBatch)}</button>
      </div>`
    : '';

  return `
    <div class="route-controls">
      <div class="controls-row">${dayPillsHtml}</div>
      <div class="controls-row">${pubFilterHtml}</div>
      <div class="search-wrap">
        <input id="searchInput" class="search-input" type="search" autocomplete="off" placeholder="${escapeHtml(t().searchPlaceholder)}" />
        <button id="searchClear" class="search-clear" aria-label="Clear search">&times;</button>
      </div>
    </div>
    ${batchBarHtml}
    <div id="routeDynamicArea">${renderClientsCardsHtml(animate)}</div>
  `;
}

function renderClientsDynamicOnly() {
  const area = document.getElementById('routeDynamicArea');
  if (area) area.innerHTML = renderClientsCardsHtml(false);
  const sc = document.getElementById('searchClear');
  if (sc) sc.classList.toggle('visible', Boolean(state.search));
}

function renderClientsCardsHtml(animate) {
  const news = getNewClients();
  const list = getVisibleClientsList();

  const newZoneHtml = news.length
    ? `<div class="new-clients-zone">
        <div class="section-head" style="margin-top:0;color:#86EFAC;">
          <span>${escapeHtml(t().newClientsTitle)}</span>
          <span>${news.length}</span>
        </div>
        <div class="new-zone-hint">${escapeHtml(t().newClientsHint)}</div>
        <div class="cards-list">${news.map((c) => renderClientCardHtml(c, true, -1)).join('')}</div>
      </div>`
    : '';

  const cardsHtml = list.length
    ? list.map((c, idx) => renderClientCardHtml(c, false, animate && idx < 12 ? idx : -1)).join('')
    : `<div class="empty-state">${escapeHtml(t().noStops)}</div>`;

  return `
    ${newZoneHtml}
    <div class="section-head">
      <span>${escapeHtml(t().routeStops)}</span>
      <span>${escapeHtml(t().stopsCount(list.length))}</span>
    </div>
    <div id="routeList" class="cards-list">${cardsHtml}</div>
  `;
}

function formatDaysReadable(daysStr) {
  const mask = parseDaysMask(daysStr);
  if (mask.every(Boolean)) return 'Mon–Sun';
  const labels = t().daysShort;
  return labels.filter((_, i) => mask[i]).join(' · ') || '—';
}

function renderClientCardHtml(client, isNewSection, staggerIdx) {
  const isMagToday = isNewSection
    ? getClientMagArray(client).length > 0
    : isMagActiveOnDay(client, state.selectedDay, state.activeBatchFilter);
  const hasMondeToday = isNewSection
    ? Number(client.monde_qty) > 0
    : !state.activeBatchFilter && isMondeActiveOnDay(client, state.selectedDay);
  const cardVariant = isMagToday && hasMondeToday ? 'card-monde-mag' : isMagToday ? 'card-mag' : '';
  const st = getClientTodayStatus(client.id);
  const log = getClientTodayLog(client.id);
  const pills = isNewSection
    ? [
        ...(Number(client.er_qty) > 0 ? [{ label: client.er_edition || "L'Est Républicain", qty: Number(client.er_qty), cls: client.er_edition ? 'pub-ici' : 'pub-er' }] : []),
        ...(Number(client.monde_qty) > 0 ? [{ label: 'Le Monde', qty: Number(client.monde_qty), cls: 'pub-monde' }] : []),
        ...getClientMagArray(client).map((m) => {
          const label = canonicalPubLabel(m.name);
          return { label, qty: Number(m.qty) || 1, cls: getPubClass(label) };
        }),
      ]
    : getClientPills(client, state.selectedDay, state.activeBatchFilter);

  const showHandle = isNewSection || state.editMode;
  const isExpanded = !state.editMode && state.expandedClientId === client.id;
  const doorCode = cleanDoorCode(client.door_code);
  const isBiz = BUSINESS_REGEX.test(normalizeStr(client.name));
  const staggerAttr = staggerIdx >= 0 ? `style="animation-delay:${staggerIdx * 18}ms"` : '';
  const staggerCls = staggerIdx >= 0 ? 'stagger-card' : '';

  const personSvg = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1"><circle cx="12" cy="8" r="4"/><path d="M5 20c0-3.5 3.1-6 7-6s7 2.5 7 6"/></svg>`;
  const buildingSvg = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1"><rect x="4" y="3" width="16" height="18" rx="2"/><path d="M9 7h1M14 7h1M9 11h1M14 11h1M9 15h1M14 15h1M10 21v-3h4v3"/></svg>`;
  const keySvg = `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3"><circle cx="7.5" cy="15.5" r="4.5"/><path d="M21 2l-9.6 9.6"/><path d="M15.5 7.5L19 11"/></svg>`;

  const detailRows = [];
  if (doorCode) detailRows.push(`<div><span>${escapeHtml(t().doorCodeLabel)}</span><strong>${escapeHtml(doorCode)}</strong></div>`);
  if (client.note) detailRows.push(`<div><span>${escapeHtml(t().noteLabel)}</span><strong>${escapeHtml(client.note)}</strong></div>`);
  if (client.subscriber_id) detailRows.push(`<div><span>${escapeHtml(t().subscriberIdLabel)}</span><strong>${escapeHtml(client.subscriber_id)}</strong></div>`);
  if (Number(client.er_qty) > 0) detailRows.push(`<div><span>${escapeHtml(t().erScheduleLabel)}</span><strong>${escapeHtml(formatDaysReadable(client.days))}</strong></div>`);
  if (Number(client.monde_qty) > 0) detailRows.push(`<div><span>${escapeHtml(t().leMondeLabel)}</span><strong>${escapeHtml(formatDaysReadable(client.monde_days || client.days))}</strong></div>`);
  const allMagsStr = formatMagazinesToString(client.magazines);
  if (allMagsStr) {
    detailRows.push(`<div><span>${escapeHtml(t().magazinesLabel)}</span><strong>${escapeHtml(allMagsStr)}${client.mag_day ? ` (${escapeHtml(client.mag_day)})` : ''}</strong></div>`);
  }

  const expandedHtml = isExpanded
    ? `<div class="client-inline-details">
        ${detailRows.length ? detailRows.join('') : `<div class="detail-empty">${escapeHtml(t().noExtraDetails)}</div>`}
        ${client.street || client.number ? `<a class="inline-maps-link pressable" href="${buildMapsUrl(client)}" target="_blank" rel="noopener noreferrer">${escapeHtml(t().openInMaps)}</a>` : ''}
      </div>`
    : '';

  return `
    <div class="swipe-wrapper ${staggerCls}" ${staggerAttr} data-id="${escapeHtml(client.id)}" data-new="${isNewSection ? '1' : '0'}">
      <div class="swipe-bg">
        <span></span>
        <span class="swipe-bg-missed">${escapeHtml(t().swipeMissed)} ✕</span>
      </div>
      <div class="client-card ${cardVariant} ${st === 'missed' ? 'is-missed' : st === 'delivered' ? 'is-delivered' : ''} ${state.editMode ? 'edit-mode-card' : ''} ${isExpanded ? 'is-expanded' : ''}" data-card-id="${escapeHtml(client.id)}">
        <div class="card-street-row">
          ${client.number ? `<span class="house-badge">${escapeHtml(client.number)}</span>` : ''}
          <span class="street-pill">${escapeHtml(client.street || '—')}</span>
          ${doorCode ? `<span class="door-pill">${keySvg}<span>${escapeHtml(doorCode)}</span></span>` : ''}
          ${isNewSection ? `<span class="new-badge">NEW</span><button class="small-btn pressable" data-place-id="${escapeHtml(client.id)}">${escapeHtml(t().placeBtn)}</button>` : ''}
          ${
            showHandle
              ? `<span class="drag-handle" data-drag-id="${escapeHtml(client.id)}" aria-label="Drag to reorder">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><circle cx="9" cy="6" r="2"/><circle cx="15" cy="6" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="15" cy="12" r="2"/><circle cx="9" cy="18" r="2"/><circle cx="15" cy="18" r="2"/></svg>
                </span>`
              : ''
          }
        </div>
        <div class="card-client-bar">
          <span class="client-identity">
            <span class="client-icon">${isBiz ? buildingSvg : personSvg}</span>
            <span class="client-name">${escapeHtml(client.name || '—')}</span>
          </span>
          ${st === 'delivered' ? `<span class="delivered-inline-pill">✓</span>` : ''}
          ${st === 'missed' ? `<span class="missed-inline-pill">${escapeHtml((log && log.reason) || 'Missed')}</span>` : ''}
          ${client.note ? `<span class="inline-note-pill">${escapeHtml(client.note)}</span>` : ''}
        </div>
        ${client.email_alert ? `<div class="inline-alert-bar">⚠ ${escapeHtml(client.email_alert)}</div>` : ''}
        <div class="pills-row">${pills.map((p) => renderPubPillHtml(p.label, p.qty, p.cls)).join('')}</div>
        ${expandedHtml}
      </div>
    </div>
  `;
}

/* --- 4. MAGS VIEW --- */
function getLocalizedDayShort(enShort) {
  const idx = I18N.en.daysShort.findIndex((d) => d.toLowerCase() === String(enShort || '').toLowerCase());
  return idx >= 0 ? t().daysShort[idx] : enShort;
}

function renderMagsView() {
  const todayShortLabel = t().daysShort[getTodayIndex()];
  const pubs = getAllPublications();
  return `
    <div class="section-head" style="margin-top:2px;">
      <span>${escapeHtml(t().magsTitle)}</span>
      <span>${state.magBatches.length}</span>
    </div>
    <p class="sheet-sub" style="margin-bottom:4px;">${escapeHtml(t().magsSub)}</p>
    <p class="wallet-hint" style="margin-bottom:12px;">${escapeHtml(t().magSwipeHint)}</p>
    <div class="wallet-stack">
      ${
        state.magBatches.length
          ? state.magBatches
              .map((b) => {
                const title = b.batch_type === 'thu' ? t().thuMags : t().monMags;
                const count = state.clients.filter(
                  (c) => c.status === 'active' && isMagActiveOnDay(c, getTodayIndex(), b.batch_type)
                ).length;
                const isDone = b.status === 'delivered';
                const isPostponed = b.status === 'postponed';
                const assigned = !isDone && !isPostponed && b.assigned_day ? b.assigned_day : '';
                let statusText = t().pending;
                let statusCls = '';
                if (isDone) {
                  statusText = t().delivered;
                  statusCls = 'done';
                } else if (isPostponed) {
                  statusText = t().postponed;
                  statusCls = 'postponed';
                } else if (assigned) {
                  statusText = t().assignedOnDay(getLocalizedDayShort(assigned));
                  statusCls = 'assigned';
                }
                const cardCls = isDone ? 'delivered' : isPostponed ? 'postponed' : '';
                return `
                  <div class="wallet-swipe-wrapper">
                    <div class="wallet-swipe-bg">
                      <span class="wallet-bg-right">→ ${escapeHtml(t().magSwipeRight(todayShortLabel))}</span>
                      <span class="wallet-bg-left">${escapeHtml(t().magSwipeLeft)} ✕</span>
                    </div>
                    <div class="wallet-card ${cardCls}" data-wallet-type="${escapeHtml(b.batch_type)}" data-wallet-week="${escapeHtml(b.week_start)}">
                      <div class="wallet-top">
                        <div class="wallet-title">${escapeHtml(title)}</div>
                        <span class="wallet-status ${statusCls}">${escapeHtml(statusText)}</span>
                      </div>
                      <div class="wallet-sub">${escapeHtml(t().batchClients(count))} · ${escapeHtml(formatShortDateLocalized(b.week_start))}${b.delivered_date ? ' · ' + escapeHtml(formatShortDateLocalized(b.delivered_date)) : ''}</div>
                      <div class="wallet-actions">
                        <button class="wallet-btn pressable" data-view-batch="${escapeHtml(b.batch_type)}">${escapeHtml(t().viewClients)}</button>
                        ${!isDone ? `<button class="wallet-btn primary pressable" data-deliver-batch="${escapeHtml(b.batch_type)}" data-week="${escapeHtml(b.week_start)}">${escapeHtml(t().markDelivered)}</button>` : ''}
                      </div>
                    </div>
                  </div>
                `;
              })
              .join('')
          : `<div class="empty-state">${escapeHtml(t().allMagsDelivered)}</div>`
      }
    </div>

    <div class="section-head" style="margin-top:20px;">
      <span>${escapeHtml(t().managePubs)}</span>
      <button id="addPubBtn" class="small-btn pressable" type="button">${escapeHtml(t().addPub)}</button>
    </div>
    <div class="pub-manage-list">
      ${pubs
        .map((p) => {
          const isArchived = p.active === false;
          return `
            <div class="pub-manage-row ${isArchived ? 'archived' : ''}">
              <div class="pub-manage-left">
                <span class="bag-dot" style="background:${escapeHtml(p.color || FALLBACK_PUB_COLOR)};"></span>
                <div style="min-width:0;">
                  <div style="font-size:14px;font-weight:700;">${escapeHtml(p.name)}</div>
                  <div class="pub-manage-meta">${escapeHtml(p.type === 'daily' ? t().dailyType : t().magazineType)} · ${escapeHtml(p.default_days || '—')}${isArchived ? ` · ${escapeHtml(t().archivedTag)}` : ''}</div>
                </div>
              </div>
              <div class="pub-manage-actions">
                <button class="small-btn pressable" data-edit-pub="${escapeHtml(p.id)}" type="button">${state.lang === 'fr' ? 'Modifier' : 'Edit'}</button>
                <button class="small-btn ${isArchived ? 'success-outline' : 'danger-outline'} pressable" data-toggle-pub="${escapeHtml(p.id)}" type="button">${escapeHtml(isArchived ? t().reactivateBtn : t().archiveBtn)}</button>
              </div>
            </div>
          `;
        })
        .join('')}
    </div>
  `;
}

/* --- 5. MESSAGES VIEW --- */
function renderMessagesView() {
  const seenBefore = state.seenBeforeMessages || new Set(loadJson(LS.SEEN_MSGS, []));
  return `
    <div class="section-head" style="margin-top:2px;">
      <span>${escapeHtml(t().messagesTitle)}</span>
      <span>${state.messages.length}</span>
    </div>
    <p class="sheet-sub" style="margin-bottom:12px;">${escapeHtml(t().messagesSub)}</p>
    ${
      state.messages.length
        ? state.messages
            .map((m) => {
              const fr = (m.text_fr || '').trim();
              const en = (m.text_en || '').trim();
              const primary = state.lang === 'fr' ? fr || en : en || fr;
              const secondary = state.lang === 'fr' ? '' : fr && fr !== en ? fr : '';
              const isNew = !seenBefore.has(m.id);
              return `
                <div class="msg-item ${isNew ? 'unread' : ''}">
                  <div class="msg-meta">
                    <span>${escapeHtml(formatShortDateLocalized(m.msg_date))}${isNew ? ' · <strong style="color:#FDE68A;">NEW</strong>' : ''}</span>
                    <span>${escapeHtml(m.tour || '')}</span>
                  </div>
                  <div class="msg-primary">${escapeHtml(primary)}</div>
                  ${secondary ? `<div class="msg-secondary">${escapeHtml(secondary)}</div>` : ''}
                </div>
              `;
            })
            .join('')
        : `<div class="empty-state">${escapeHtml(t().noMessages)}</div>`
    }
  `;
}

/* --- 6. SETTINGS VIEW --- */
function renderSettingsView() {
  const safePhoto = isSafeDataImage(state.profile.photo) ? state.profile.photo : '';
  const avatarInner = safePhoto
    ? `<img src="${safePhoto}" alt="Profile" />`
    : `<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="8" r="4"/><path d="M5 20c0-3.5 3.1-6 7-6s7 2.5 7 6"/></svg>`;

  const curMapStyle = navCtrl.styleKey || 'dark';
  const displayName = getDisplayUserName() || (state.user && state.user.email) || 'Courier';
  const todayStr = todayIso();
  const activeOrUpcomingDelegations = (state.delegations || []).filter((d) => !d.end_date || d.end_date >= todayStr);

  return `
    <div class="dash-grid">
      <!-- Courier Profile -->
      <section class="dash-card">
        <h2 class="sheet-title">${escapeHtml(t().profileTitle)}</h2>
        <p class="sheet-sub">${escapeHtml(t().profileSub)}</p>
        <div class="profile-row">
          <label class="profile-avatar-btn pressable" for="profilePhotoInput">${avatarInner}</label>
          <input id="profilePhotoInput" type="file" accept="image/*" style="display:none;" />
          <div style="font-size:13px;color:var(--text-muted);line-height:1.4;min-width:0;">
            <strong style="color:var(--text);font-size:15px;">${escapeHtml(displayName)}</strong><br/>
            ${escapeHtml(t().profilePhotoHint)}
            <div class="profile-photo-actions">
              <label class="small-btn pressable" for="profilePhotoInput">${escapeHtml(t().changePhoto)}</label>
              ${safePhoto ? `<button id="deleteProfilePhotoBtn" type="button" class="small-btn danger-outline pressable">${escapeHtml(t().deletePhoto)}</button>` : ''}
            </div>
          </div>
        </div>
        <label class="field-label" for="profileNameInput">${escapeHtml(t().courierName)}</label>
        <input id="profileNameInput" class="text-input" type="text" value="${escapeHtml(displayName)}" />
        <div class="sheet-footer">
          <button id="saveProfileBtn" class="btn primary pressable">${escapeHtml(t().saveProfile)}</button>
        </div>
      </section>

      <!-- Navigation Preferences (auto-advance & map rotation managed by depot settings) -->
      <section class="dash-card">
        <h2 class="sheet-title">${escapeHtml(t().ridingTitle)}</h2>
        <div class="toggle-row">
          <div>
            <div style="font-weight:700;font-size:14.5px;">${escapeHtml(t().spokenArrivalsTitle)}</div>
            <div style="font-size:12.5px;color:var(--text-muted);">${escapeHtml(t().spokenArrivalsSub)}</div>
          </div>
          <label class="toggle-switch">
            <input type="checkbox" id="toggleSpoken" ${state.riding.spokenArrivals ? 'checked' : ''} />
            <span class="toggle-slider"></span>
          </label>
        </div>
        <label class="field-label" style="margin-top:12px;">${escapeHtml(t().mapThemeLabel)}</label>
        <div class="lang-toggle">
          <button class="lang-opt pressable ${curMapStyle === 'dark' ? 'active' : ''}" data-set-map-style="dark" type="button">${escapeHtml(t().darkTheme)}</button>
          <button class="lang-opt pressable ${curMapStyle === 'liberty' ? 'active' : ''}" data-set-map-style="liberty" type="button">${escapeHtml(t().libertyTheme)}</button>
        </div>
      </section>

      ${
        state.activeRoute
          ? `<section class="dash-card">
              <h2 class="sheet-title">${escapeHtml(t().substituteAccess)}</h2>
              <p class="sheet-sub">${escapeHtml(t().substituteSub)}</p>
              ${
                activeOrUpcomingDelegations.length
                  ? activeOrUpcomingDelegations
                      .map(
                        (d) => `
                          <div class="member-row">
                            <div style="min-width:0;">
                              <strong>${escapeHtml(d.substitute_email)}</strong>
                              <div style="font-size:11.5px;color:var(--text-muted);">${escapeHtml(formatShortDateLocalized(d.start_date))} → ${escapeHtml(formatShortDateLocalized(d.end_date))}</div>
                            </div>
                            <button class="small-btn danger-outline pressable" data-remove-delegation="${escapeHtml(d.id)}" type="button">${escapeHtml(t().revokeBtn)}</button>
                          </div>
                        `
                      )
                      .join('')
                  : `<div style="font-size:12.5px;color:var(--text-muted);margin-bottom:8px;">${escapeHtml(t().noDelegations)}</div>`
              }
              <label class="field-label" for="subEmail">${escapeHtml(t().subEmailLabel)}</label>
              <input id="subEmail" class="text-input" type="email" placeholder="substitute@example.com" />
              <div class="form-grid-2">
                <div>
                  <label class="field-label" for="subFrom">${escapeHtml(t().startDateLabel)}</label>
                  <input id="subFrom" class="text-input" type="date" value="${todayStr}" />
                </div>
                <div>
                  <label class="field-label" for="subUntil">${escapeHtml(t().endDateLabel)}</label>
                  <input id="subUntil" class="text-input" type="date" value="${todayStr}" />
                </div>
              </div>
              <div class="sheet-footer">
                <button id="inviteSubBtn" class="btn primary pressable" type="button">${escapeHtml(t().addSubBtn)}</button>
              </div>
            </section>`
          : ''
      }

      <!-- Route Setup & Admin Accordion (collapsed by default) -->
      <details class="admin-accordion" ${!state.activeRoute ? 'open' : ''}>
        <summary>${escapeHtml(t().routeSetupAdmin)}</summary>
        <div class="admin-accordion-body">
          ${
            state.activeRoute
              ? `<section class="dash-card">
                  <h2 class="sheet-title">${escapeHtml(state.activeRoute.name)}</h2>
                  <p class="sheet-sub">Paste a daily depot email or import clients via CSV directly into this route.</p>
                  <div class="sheet-footer">
                    <button id="openPasteEmailBtn" class="btn pressable" type="button">Paste Email</button>
                    <button id="openCsvImportBtn" class="btn primary pressable" type="button">Import CSV</button>
                  </div>
                </section>`
              : ''
          }

          <section class="dash-card">
            <h2 class="sheet-title">Create New Route</h2>
            <p class="sheet-sub">Set up a new route with its depot tour codes.</p>
            <label class="field-label" for="newRouteName">Route Name</label>
            <input id="newRouteName" class="text-input" type="text" placeholder="Boucle" />
            <label class="field-label" for="newRouteTours">Depot Tour Codes (comma-separated)</label>
            <input id="newRouteTours" class="text-input" type="text" value="" />
            <div class="sheet-footer">
              <button id="createRouteBtn" class="btn primary pressable" type="button">Create Route</button>
            </div>
          </section>
        </div>
      </details>

      <!-- Language, Force Full Sync & Sign Out -->
      <section class="dash-card">
        <h2 class="sheet-title">${escapeHtml(t().settingsTitle)}</h2>
        <label class="field-label">${escapeHtml(t().language)}</label>
        <div class="lang-toggle">
          <button class="lang-opt pressable ${state.lang === 'en' ? 'active' : ''}" data-set-lang="en">English</button>
          <button class="lang-opt pressable ${state.lang === 'fr' ? 'active' : ''}" data-set-lang="fr">Français</button>
        </div>
        <div style="margin-top:12px;font-size:12.5px;color:var(--text-muted);">
          ${escapeHtml(t().signedInAs)} <strong>${escapeHtml(state.user.email || '')}</strong> · ${escapeHtml(t().offlineQueue)}: ${loadOfflineQueue().length}
        </div>
        <div class="sheet-footer">
          <button id="forceFullSyncBtn" class="btn pressable" type="button">${escapeHtml(t().forceFullSync)}</button>
          <button id="signOutBtn" class="btn danger-outline pressable" type="button">${escapeHtml(t().signOut)}</button>
        </div>
      </section>
    </div>
  `;
}

/* ============================================================================
 * PROFILE PHOTO PICKER (160x160 OFFLINE BASE64)
 * ========================================================================== */
function handleProfilePhotoPick(e) {
  const file = e.target.files && e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    const img = new Image();
    img.onload = () => {
      const size = 160;
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d');
      const minSide = Math.min(img.width, img.height);
      ctx.drawImage(img, (img.width - minSide) / 2, (img.height - minSide) / 2, minSide, minSide, 0, 0, size, size);
      state.profile.photo = canvas.toDataURL('image/jpeg', 0.78);
      saveProfile();
      render(false);
      showToast(t().profileSaved);
    };
    img.src = reader.result;
  };
  reader.readAsDataURL(file);
}

/* ============================================================================
 * ACTIONS: DELIVER, MISSED, MAGS, CLIENT CRUD, SESSION START/FINISH
 * ========================================================================== */
async function startOrResumeSession() {
  if (!state.activeRouteId || !state.user) return;
  // Prime speechSynthesis inside a user gesture so Android Chrome allows later GPS announcements
  if (state.riding.spokenArrivals && 'speechSynthesis' in window) {
    try {
      const prime = new SpeechSynthesisUtterance('');
      prime.volume = 0;
      window.speechSynthesis.speak(prime);
    } catch {}
  }
  if (!state.routeSession || state.routeSession.finished_at) {
    const todayClients = getClientsForDay(getTodayIndex());
    const newSess = {
      id: crypto.randomUUID(),
      route_id: state.activeRouteId,
      user_id: state.user.id,
      session_date: todayIso(),
      started_at: new Date().toISOString(),
      finished_at: null,
      stops_total: todayClients.length,
      stops_completed: 0,
      stops_missed: 0,
      mairie_count: state.activeRoute ? state.activeRoute.mairie_count : null,
    };
    state.routeSession = newSess;
    persistCurrentCache();
    await mutateOrQueue({ type: 'upsertSession', payload: newSess });
  }
  setTab('navigate');
}

async function reopenCompletedSession() {
  if (!state.routeSession) return;
  const updated = { ...state.routeSession, finished_at: null };
  state.routeSession = updated;
  state.showDoneMissedList = false;
  persistCurrentCache();
  render(false);
  showToast(t().sessionReopened);
  await mutateOrQueue({ type: 'upsertSession', payload: updated });
}

async function resetActiveSession() {
  if (!state.routeSession) return;
  const oldId = state.routeSession.id;
  state.routeSession = null;
  persistCurrentCache();
  render(false);
  showToast(t().timerReset);
  if (oldId) {
    await mutateOrQueue({ type: 'deleteSession', payload: { id: oldId } });
  }
}

function unmissClientToday(clientId) {
  if (!state.activeRouteId) return;
  const prevLogs = structuredClone(state.deliveryLogs);
  navigator.vibrate?.(25);
  state.deliveryLogs = state.deliveryLogs.filter((l) => l.client_id !== clientId);
  persistCurrentCache();
  if (state.activeTab === 'navigate') {
    renderNavCarouselOnly();
    renderNavHudOnly();
    navCtrl.renderPins();
  } else render(false);

  showToast(t().undone, {
    onCommit: () =>
      mutateOrQueue({
        type: 'deleteDeliveryLog',
        payload: { route_id: state.activeRouteId, client_id: clientId, log_date: todayIso() },
      }),
    onUndo: () => {
      state.deliveryLogs = prevLogs;
      persistCurrentCache();
      if (state.activeTab === 'navigate') {
        renderNavCarouselOnly();
        renderNavHudOnly();
        navCtrl.renderPins();
      } else render(false);
    },
  });
}

async function updateMagBatch(batchType, weekStart, patch, toastMsg) {
  let row = state.magBatches.find((b) => b.batch_type === batchType && b.week_start === weekStart);
  if (!row) {
    row = { route_id: state.activeRouteId, week_start: weekStart, batch_type: batchType, status: 'pending', assigned_day: null, delivered_date: null };
    state.magBatches.push(row);
  }
  Object.assign(row, patch);
  persistCurrentCache();
  render(false);
  showToast(toastMsg);
  await mutateOrQueue({
    type: 'upsertMagBatch',
    payload: {
      route_id: state.activeRouteId,
      week_start: weekStart,
      batch_type: batchType,
      status: row.status,
      assigned_day: row.assigned_day || null,
      delivered_date: row.delivered_date || null,
    },
  });
}

/* ============================================================================
 * MODALS: MISSED, ADD/EDIT/STOP CLIENT, FINISH TOUR, PLACE NEW, STOPS DRAWER
 * ========================================================================== */
function openModal(id) { document.getElementById(id).classList.add('open'); }
function closeModal(id) { document.getElementById(id).classList.remove('open'); }

function openMissedModal(clientId) {
  const client = state.clients.find((c) => c.id === clientId);
  if (!client) return;
  state.modalClient = client;
  state.selectedReason = t().reasons[0];
  document.getElementById('missedTitle').textContent = t().missedTitle;
  document.getElementById('missedClientInfo').textContent = `${formatAddress(client)} — ${client.name}`;
  document.getElementById('missedNoteLabel').textContent = t().noteOptional;
  document.getElementById('missedNoteInput').placeholder = t().notePlaceholder;
  document.getElementById('missedNoteInput').value = '';
  document.getElementById('missedCancelBtn').textContent = t().cancel;
  document.getElementById('missedConfirmBtn').textContent = t().saveMissed;
  document.getElementById('reasonGrid').innerHTML = t()
    .reasons.map((r, i) => `<button class="reason-btn pressable ${i === 0 ? 'selected' : ''}" data-reason="${escapeHtml(r)}">${escapeHtml(r)}</button>`)
    .join('');
  openModal('missedModal');
}

function mapReasonToIssueType(reason) {
  const r = normalizeStr(reason);
  if (r.includes('door') || r.includes('porte')) return 'door_locked';
  if (r.includes('qty') || r.includes('quantite')) return 'short_qty';
  if (r.includes('paper') || r.includes('journal')) return 'missed';
  return 'other';
}

function confirmMissed() {
  const client = state.modalClient;
  if (!client || !state.user) return;
  const reason = state.selectedReason || t().reasons[0];
  const note = document.getElementById('missedNoteInput').value.trim();
  const prevLogs = structuredClone(state.deliveryLogs);

  const newLog = {
    id: crypto.randomUUID(),
    route_id: state.activeRouteId,
    client_id: client.id,
    logged_by: state.user.id,
    log_date: todayIso(),
    issue_type: mapReasonToIssueType(reason),
    reason,
    note,
    created_at: new Date().toISOString(),
  };

  // One-row-per-day status: replace any prior log for this client today
  navigator.vibrate?.(25);
  state.deliveryLogs = state.deliveryLogs.filter((l) => l.client_id !== client.id);
  state.deliveryLogs.push(newLog);
  persistCurrentCache();
  closeModal('missedModal');

  if (state.activeTab === 'navigate') {
    renderNavCarouselOnly();
    renderNavHudOnly();
    navCtrl.renderPins();
  } else {
    render(false);
  }

  showToast(t().missedLogged, {
    onCommit: () => mutateOrQueue({ type: 'replaceDeliveryLog', payload: newLog }),
    onUndo: () => {
      state.deliveryLogs = prevLogs;
      persistCurrentCache();
      if (state.activeTab === 'navigate') {
        renderNavCarouselOnly();
        renderNavHudOnly();
        navCtrl.renderPins();
      } else render(false);
    },
  });
}

function renderEditingMagsChips() {
  const listEl = document.getElementById('cMagChipsList');
  const selEl = document.getElementById('cMagAddSelect');
  const addBtn = document.getElementById('cMagAddBtn');
  if (!listEl || !selEl) return;

  if (addBtn) addBtn.textContent = t().addMagBtn;
  const secLbl = document.getElementById('cMagSectionLabel');
  if (secLbl) secLbl.textContent = t().magazinesLabel;

  listEl.innerHTML = state.editingMags.length
    ? state.editingMags
        .map((m, idx) => {
          const color = getPubColor(m.name);
          const dayVal = m.day || getDefaultMagDayForName(m.name) || 'Mon';
          return `
            <div class="mag-chip-row" data-mag-idx="${idx}">
              <span class="mag-chip-dot" style="background:${escapeHtml(color)};"></span>
              <span class="mag-chip-name">${escapeHtml(canonicalPubLabel(m.name))}</span>
              <input class="mag-chip-qty" type="number" min="1" value="${Number(m.qty) || 1}" data-mag-qty="${idx}" aria-label="Qty" />
              <input class="mag-chip-day" type="text" value="${escapeHtml(dayVal)}" placeholder="Mon/Thu" data-mag-day="${idx}" aria-label="Day" />
              <button class="mag-chip-remove pressable" type="button" data-mag-remove="${idx}" aria-label="Remove">&times;</button>
            </div>
          `;
        })
        .join('')
    : `<div style="font-size:12.5px;color:var(--text-muted);padding:4px 2px;">${escapeHtml(t().noMagsAssigned)}</div>`;

  const activeMags = getActiveMagPublications();
  selEl.innerHTML =
    `<option value="">${escapeHtml(t().selectMag)}</option>` +
    activeMags.map((p) => `<option value="${escapeHtml(p.name)}">${escapeHtml(p.name)} (${escapeHtml(p.default_days || 'Mon')})</option>`).join('');
}

function openClientModal(clientId = null) {
  const client = clientId ? state.clients.find((c) => c.id === clientId) : null;
  state.editingClientId = client ? client.id : null;
  document.getElementById('clientModalTitle').textContent = client ? t().editClientTitle : t().addClientTitle;
  document.getElementById('clientModalSub').textContent = t().clientSub;
  document.getElementById('clientCancelBtn').textContent = t().cancel;
  document.getElementById('clientSaveBtn').textContent = t().saveClient;
  document.getElementById('stopClientBtn').textContent = t().markStopped;
  document.getElementById('stopClientWrap').style.display = client ? 'block' : 'none';

  document.getElementById('cNumber').value = client ? client.number || '' : '';
  document.getElementById('cDoorCode').value = client ? client.door_code || '' : '';
  document.getElementById('cStreet').value = client ? client.street || '' : '';
  document.getElementById('cName').value = client ? client.name || '' : '';
  document.getElementById('cNote').value = client ? client.note || '' : '';
  document.getElementById('cErQty').value = client ? Number(client.er_qty) || 0 : 1;
  document.getElementById('cMondeQty').value = client ? Number(client.monde_qty) || 0 : 0;
  document.getElementById('cErEdition').value = client ? client.er_edition || '' : '';
  document.getElementById('cDays').value = client ? client.days || 'LMMJVSD' : 'LMMJVSD';
  renderDaysPicker(parseDaysMask(document.getElementById('cDays').value));
  document.getElementById('cMondeDays').value = client ? client.monde_days || '' : '';

  state.editingMags = client
    ? getClientMagArray(client).map((m) => {
        const resolvedDays = getMagItemDays(m, client);
        const dayStr = m.day || (resolvedDays.length ? resolvedDays.map((d) => d.charAt(0).toUpperCase() + d.slice(1)).join(',') : '');
        return { name: canonicalPubLabel(m.name), qty: Number(m.qty) || 1, day: dayStr };
      })
    : [];
  renderEditingMagsChips();

  const mapsWrap = document.getElementById('clientMapsWrap');
  const mapsLink = document.getElementById('clientMapsLink');
  if (mapsWrap && mapsLink) {
    if (client && (client.street || client.number)) {
      mapsLink.href = buildMapsUrl(client);
      mapsWrap.style.display = 'block';
    } else {
      mapsWrap.style.display = 'none';
    }
  }
  openModal('clientModal');
}

function openPubModal(pubId = null) {
  const pub = pubId ? getAllPublications().find((p) => p.id === pubId) : null;
  state.editingPubId = pub ? pub.id : null;
  document.getElementById('pubModalTitle').textContent = pub ? t().editPubTitle : t().addPubTitle;
  document.getElementById('pubNameLabel').textContent = t().nameLabel;
  document.getElementById('pubTypeLabel').textContent = t().typeLabel;
  document.getElementById('pubColorLabel').textContent = t().colorLabel;
  document.getElementById('pubDaysLabel').textContent = t().defaultDaysLabel;
  document.getElementById('pubCancelBtn').textContent = t().cancel;
  document.getElementById('pubSaveBtn').textContent = t().saveBtn;

  document.getElementById('pubNameInput').value = pub ? pub.name || '' : '';
  document.getElementById('pubTypeSelect').value = pub ? pub.type || 'magazine' : 'magazine';
  document.getElementById('pubColorInput').value = (pub && pub.color) || '#3B82F6';
  document.getElementById('pubDaysInput').value = pub ? pub.default_days || 'Mon' : 'Mon';
  openModal('pubModal');
}

async function savePubFromModal() {
  const name = document.getElementById('pubNameInput').value.trim();
  const type = document.getElementById('pubTypeSelect').value === 'daily' ? 'daily' : 'magazine';
  const color = document.getElementById('pubColorInput').value || FALLBACK_PUB_COLOR;
  const default_days = document.getElementById('pubDaysInput').value.trim() || (type === 'daily' ? 'LMMJVSD' : 'Mon');
  const depotId = (state.activeRoute && state.activeRoute.depot_id) || (state.activeDepot && state.activeDepot.id);
  if (!name || !depotId) return;

  const existing = state.editingPubId ? state.publications.find((p) => p.id === state.editingPubId) : null;
  if (existing) {
    Object.assign(existing, { name, type, color, default_days });
    persistCurrentCache();
    closeModal('pubModal');
    render(false);
    showToast(t().pubUpdated);
    await mutateOrQueue({ type: 'updatePublication', payload: { id: existing.id, name, type, color, default_days } });
  } else {
    const maxSort = state.publications.reduce((m, p) => Math.max(m, Number(p.sort_order) || 0), 100);
    const created = {
      id: crypto.randomUUID(),
      depot_id: depotId,
      name,
      type,
      color,
      default_days,
      active: true,
      sort_order: maxSort + 10,
    };
    state.publications.push(created);
    persistCurrentCache();
    closeModal('pubModal');
    render(false);
    showToast(t().pubSaved);
    await mutateOrQueue({ type: 'insertPublication', payload: created });
  }
}

async function togglePubActive(pubId) {
  const pub = state.publications.find((p) => p.id === pubId);
  if (!pub) return;
  pub.active = pub.active === false;
  persistCurrentCache();
  render(false);
  showToast(t().pubUpdated);
  await mutateOrQueue({ type: 'updatePublication', payload: { id: pub.id, active: pub.active } });
}

function renderDaysPicker(mask) {
  const picker = document.getElementById('cDaysPicker');
  if (!picker) return;
  const labels = t().daysShort;
  picker.innerHTML = labels
    .map(
      (lbl, idx) =>
        `<button type="button" class="day-toggle-btn pressable ${mask[idx] ? 'active' : ''}" data-day-toggle="${idx}">${escapeHtml(lbl)}</button>`
    )
    .join('');
  document.getElementById('cDays').value = encodeDaysMask(mask);
}

async function saveClientFromModal() {
  const number = document.getElementById('cNumber').value.trim();
  const street = document.getElementById('cStreet').value.trim();
  const name = document.getElementById('cName').value.trim();
  if (!street && !name) return;

  const existing = state.editingClientId ? state.clients.find((c) => c.id === state.editingClientId) : null;
  const addressChanged = !existing || existing.street !== street || existing.number !== number || existing.lat == null;

  let coords = existing ? { lat: existing.lat, lng: existing.lng } : { lat: null, lng: null };
  if (addressChanged && navigator.onLine && street) {
    const geo = await geocodeAddress(number, street, getActiveLocationContext());
    if (geo) coords = geo;
  }

  // Clean per-magazine list & automatically recalculate client.mag_day from remaining magazines
  const parsedMags = state.editingMags
    .filter((m) => m && m.name && m.name.trim())
    .map((m) => {
      const obj = { name: m.name.trim(), qty: Math.max(1, Number(m.qty) || 1) };
      const d = String(m.day || '').trim();
      if (d) obj.day = d;
      return obj;
    });
  const uniqDays = Array.from(
    new Set(
      parsedMags.flatMap((m) => {
        const raw = m.day || getDefaultMagDayForName(m.name);
        return parseMagDayTokens(raw);
      })
    )
  );
  const magDay = uniqDays.map((d) => d.charAt(0).toUpperCase() + d.slice(1)).join(',');

  const fields = {
    number,
    door_code: document.getElementById('cDoorCode').value.trim(),
    street,
    building_key: makeBuildingKey(street, number),
    name,
    note: document.getElementById('cNote').value.trim(),
    er_qty: Math.max(0, Number(document.getElementById('cErQty').value) || 0),
    monde_qty: Math.max(0, Number(document.getElementById('cMondeQty').value) || 0),
    er_edition: document.getElementById('cErEdition').value.trim(),
    days: document.getElementById('cDays').value.trim().toUpperCase() || 'LMMJVSD',
    monde_days: document.getElementById('cMondeDays').value.trim().toUpperCase(),
    magazines: parsedMags,
    mag_day: magDay,
    lat: coords.lat,
    lng: coords.lng,
  };

  if (existing) {
    Object.assign(existing, fields);
    persistCurrentCache();
    closeModal('clientModal');
    render(false);
    showToast(t().clientUpdated);
    await mutateOrQueue({ type: 'updateClient', payload: { id: existing.id, ...fields } });
  } else {
    const maxOrder = state.clients.reduce((m, c) => Math.max(m, Number(c.sort_order) || 0), 0);
    const newClient = {
      id: crypto.randomUUID(),
      route_id: state.activeRouteId,
      depot_id: (state.activeRoute && state.activeRoute.depot_id) || (state.activeDepot && state.activeDepot.id) || null,
      sort_order: maxOrder + 10,
      ...fields,
      status: 'active',
      email_alert: null,
      updated_at: new Date().toISOString(),
    };
    state.clients.push(newClient);
    persistCurrentCache();
    closeModal('clientModal');
    render(false);
    showToast(t().clientAdded);
    await mutateOrQueue({ type: 'insertClient', payload: newClient });
  }
}

function stopEditingClient() {
  const client = state.clients.find((c) => c.id === state.editingClientId);
  if (!client) return;
  const prevStatus = client.status;
  client.status = 'stopped';
  persistCurrentCache();
  closeModal('clientModal');
  render(false);

  showToast(t().clientStopped, {
    onCommit: () => mutateOrQueue({ type: 'updateClient', payload: { id: client.id, status: 'stopped' } }),
    onUndo: () => {
      client.status = prevStatus || 'active';
      persistCurrentCache();
      render(false);
    },
  });
}

async function finishRouteImmediately() {
  const todayClients = getClientsForDay(getTodayIndex());
  const missedCount = getMissedClientsToday().length;
  const completedCount = Math.max(0, todayClients.length - missedCount);

  const sess = state.routeSession
    ? { ...state.routeSession }
    : {
        id: crypto.randomUUID(),
        route_id: state.activeRouteId,
        user_id: state.user.id,
        session_date: todayIso(),
        started_at: new Date().toISOString(),
      };
  sess.finished_at = new Date().toISOString();
  sess.stops_total = todayClients.length;
  sess.stops_completed = completedCount;
  sess.stops_missed = missedCount;
  sess.mairie_count = state.activeRoute ? state.activeRoute.mairie_count : null;

  state.routeSession = sess;
  persistCurrentCache();
  setTab('home');
  showToast(t().tourLogged);
  await mutateOrQueue({ type: 'upsertSession', payload: sess });
}

function openPlaceModal(clientId) {
  const client = state.clients.find((c) => c.id === clientId);
  if (!client) return;
  state.placeClientId = clientId;
  document.getElementById('placeTitle').textContent = t().placeTitle;
  document.getElementById('placeClientInfo').textContent = `${formatAddress(client)} — ${client.name}`;
  document.getElementById('placeSelectLabel').textContent = t().placeSelectLabel;
  document.getElementById('placeCancelBtn').textContent = t().cancel;
  document.getElementById('placeConfirmBtn').textContent = t().confirmPlace;
  const active = getVisibleClientsList();
  document.getElementById('placeSelect').innerHTML =
    `<option value="0">${escapeHtml(t().placeTop)}</option>` +
    active.map((c, i) => `<option value="${i + 1}">${escapeHtml(formatAddress(c))} — ${escapeHtml(c.name)}</option>`).join('');
  openModal('placeModal');
}

function openStopsDrawer() {
  renderStopsDrawerContents();
  openModal('stopsDrawerModal');
}

function buildDirectionsUrl(g) {
  if (g.lat != null && g.lng != null && Number.isFinite(Number(g.lat)) && Number.isFinite(Number(g.lng))) {
    return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${g.lat},${g.lng}`)}`;
  }
  const loc = getActiveLocationContext();
  const dest = [formatAddress(g), loc.postalCode, loc.city, loc.country].filter(Boolean).join(' ');
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(dest)}`;
}

function renderStopsDrawerContents() {
  const todayIdx = getTodayIndex();
  const pubTabs = document.getElementById('stopsPubFilters');
  const listEl = document.getElementById('stopsDrawerList');
  const titleEl = document.getElementById('stopsDrawerTitle');
  const searchEl = document.getElementById('stopsDrawerSearch');
  const closeEl = document.getElementById('stopsDrawerCloseBtn');
  if (titleEl) titleEl.textContent = t().stopsTitle;
  if (searchEl) searchEl.placeholder = t().searchStopPlaceholder;
  if (closeEl) closeEl.textContent = t().closeBtn;

  const allGroups = groupClientsByBuilding(getClientsForDay(todayIdx));
  const missedGroupCount = allGroups.filter((g) => g.clients.some((c) => getClientTodayStatus(c.id) === 'missed')).length;
  if (state.stopsDrawerPub === 'missed' && missedGroupCount === 0) {
    state.stopsDrawerPub = 'all';
  }

  pubTabs.innerHTML = [
    `<button class="filter-pill pressable ${state.stopsDrawerPub === 'all' ? 'active' : ''}" data-drawer-pub="all" type="button">${escapeHtml(t().allFilter)}</button>`,
    `<button class="filter-pill pub-monde pressable ${state.stopsDrawerPub === 'monde' ? 'active' : ''}" style="--pub-c:${getPubColor('Le Monde')};" data-drawer-pub="monde" type="button"><span class="pub-dot"></span><span>Le Monde</span></button>`,
    `<button class="filter-pill pub-point pressable ${state.stopsDrawerPub === 'mags' ? 'active' : ''}" style="--pub-c:${getPubColor('Le Point')};" data-drawer-pub="mags" type="button"><span class="pub-dot"></span><span>${escapeHtml(t().magazinesFilter)}</span></button>`,
    missedGroupCount > 0
      ? `<button class="filter-pill pill-missed pressable ${state.stopsDrawerPub === 'missed' ? 'active' : ''}" data-drawer-pub="missed" type="button"><span class="pub-dot"></span><span>${escapeHtml(t().notDeliveredFilter(missedGroupCount))}</span></button>`
      : '',
  ].join('');

  const q = normalizeStr(state.stopsDrawerSearch);

  const filtered = allGroups
    .map((g, idx) => ({ g, idx }))
    .filter(({ g }) => {
      if (state.stopsDrawerPub === 'missed') {
        return g.clients.some((c) => getClientTodayStatus(c.id) === 'missed');
      }
      return g.clients.some((c) => clientMatchesPubFilter(c, state.stopsDrawerPub, todayIdx));
    })
    .filter(({ g }) => {
      if (!q) return true;
      return normalizeStr(`${g.number} ${g.street} ${g.clients.map((c) => c.name).join(' ')}`).includes(q);
    });

  listEl.innerHTML = filtered.length
    ? filtered
        .map(({ g, idx }) => {
          const isMissed = g.clients.some((c) => getClientTodayStatus(c.id) === 'missed');
          const isActive = idx === state.navActiveIdx;
          return `
            <div class="stops-drawer-item ${isActive ? 'active' : ''} ${isMissed ? 'is-missed' : ''}" data-jump-bldg="${idx}">
              <span class="stop-idx-badge">${idx + 1}</span>
              <div class="stop-row-main">
                <div class="stop-row-addr">${escapeHtml(formatAddress(g))}${isMissed ? '<span class="stop-missed-dot" title="Not Delivered"></span>' : ''}</div>
                <div class="stop-row-clients">${escapeHtml(g.clients.map((c) => c.name).join(', '))}</div>
              </div>
            </div>
          `;
        })
        .join('')
    : `<div class="empty-state" style="padding:18px;">${escapeHtml(t().noMatchingStops)}</div>`;
}

/* ============================================================================
 * IN-APP CSV IMPORTER
 * ========================================================================== */
function parseCsvRows(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];
    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') inQuotes = false;
      else cell += ch;
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell.trim());
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && next === '\n') i++;
      row.push(cell.trim());
      if (row.some((v) => v !== '')) rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  if (cell.length || row.length) {
    row.push(cell.trim());
    if (row.some((v) => v !== '')) rows.push(row);
  }
  return rows;
}

const CSV_TARGET_FIELDS = ['street', 'number', 'name', 'er_qty', 'er_edition', 'monde_qty', 'magazines', 'mag_day', 'days', 'monde_days', 'door_code', 'note', 'status'];

document.getElementById('csvFileInput').addEventListener('change', (e) => {
  const file = e.target.files && e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    const rows = parseCsvRows(String(reader.result || ''));
    if (rows.length < 2) return;
    const headers = rows[0];
    state.csvParsed = { headers, rows: rows.slice(1) };

    const area = document.getElementById('csvMappingArea');
    area.innerHTML =
      `<div style="font-size:12.5px;color:#86EFAC;margin-bottom:8px;">Loaded ${rows.length - 1} rows. Verify column mapping:</div>` +
      `<div class="form-grid-2">${CSV_TARGET_FIELDS.map((field) => {
        const autoIdx = headers.findIndex((h) => h.toLowerCase().trim() === field);
        return `<div><label class="field-label" style="margin:4px 0 2px;">${field}</label><select class="select-input" data-csv-map="${field}"><option value="-1">— skip —</option>${headers
          .map((h, idx) => `<option value="${idx}" ${idx === autoIdx ? 'selected' : ''}>${escapeHtml(h)}</option>`)
          .join('')}</select></div>`;
      }).join('')}</div>`;
    document.getElementById('csvRunBtn').disabled = false;
  };
  reader.readAsText(file);
});

document.getElementById('csvRunBtn').addEventListener('click', async () => {
  if (!state.csvParsed || !state.activeRouteId) return;
  const btn = document.getElementById('csvRunBtn');
  const statusEl = document.getElementById('csvImportStatus');
  const doGeocode = document.getElementById('csvGeocodeCheck').checked;
  const modeSel = document.getElementById('csvImportMode');
  const importMode = modeSel ? modeSel.value : 'append';
  const activeCount = state.clients.filter((c) => c.status === 'active').length;

  if (activeCount > 0) {
    const promptMsg =
      importMode === 'replace'
        ? `Replace mode: this will mark ${activeCount} existing active clients as Stopped and import ${state.csvParsed.rows.length} rows from CSV. Continue?`
        : `Append mode: you already have ${activeCount} active clients. Importing ${state.csvParsed.rows.length} rows will APPEND them (may create duplicates). Continue?`;
    if (!window.confirm(promptMsg)) return;
  }

  btn.disabled = true;

  const map = {};
  document.querySelectorAll('[data-csv-map]').forEach((sel) => {
    map[sel.dataset.csvMap] = Number(sel.value);
  });

  const payload = [];
  const rows = state.csvParsed.rows;
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const get = (f) => (map[f] >= 0 ? String(r[map[f]] || '').trim() : '');
    const street = get('street');
    const number = get('number');
    const name = get('name');
    if (!street && !name) continue;
    const rawStatus = get('status').toLowerCase();
    const status = rawStatus === 'stopped' ? 'stopped' : rawStatus === 'new' ? 'new' : 'active';

    let lat = null;
    let lng = null;
    if (doGeocode && street) {
      statusEl.textContent = `Geocoding ${i + 1} / ${rows.length}…`;
      const geo = await geocodeAddress(number, street, getActiveLocationContext());
      if (geo) {
        lat = geo.lat;
        lng = geo.lng;
      }
      await new Promise((res) => setTimeout(res, 110));
    }

    payload.push({
      route_id: state.activeRouteId,
      depot_id: (state.activeRoute && state.activeRoute.depot_id) || (state.activeDepot && state.activeDepot.id) || null,
      sort_order: (i + 1) * 10,
      street,
      number,
      building_key: makeBuildingKey(street, number),
      name,
      er_qty: Number(get('er_qty')) || 0,
      er_edition: get('er_edition'),
      monde_qty: Number(get('monde_qty')) || 0,
      magazines: formatMagazinesForDb(get('magazines')),
      mag_day: get('mag_day'),
      days: get('days') || 'LMMJVSD',
      monde_days: get('monde_days'),
      door_code: get('door_code'),
      note: get('note'),
      status,
      lat,
      lng,
    });
  }

  statusEl.textContent = `Uploading ${payload.length} clients to Supabase…`;
  try {
    if (importMode === 'replace' && activeCount > 0) {
      const { error: stopErr } = await sb
        .from('clients')
        .update({ status: 'stopped' })
        .eq('route_id', state.activeRouteId)
        .eq('status', 'active');
      if (stopErr) throw stopErr;
    }
    for (let i = 0; i < payload.length; i += 100) {
      const { error } = await sb.from('clients').insert(payload.slice(i, i + 100));
      if (error) throw error;
    }
    closeModal('csvImportModal');
    showToast(`Imported ${payload.length} clients!`);
    await loadActiveRoute(true, true);
  } catch (err) {
    statusEl.textContent = `Error: ${err.message}`;
  } finally {
    btn.disabled = false;
  }
});

/* ============================================================================
 * SMOOTH 60FPS SWIPE (rAF + translate3d) + TAB SWIPE OWNERSHIP + CAROUSEL SWIPE
 * ========================================================================== */
let swipeState = null;
let lastClientSwipeTs = 0;

function resetCardSwipe(s) {
  if (!s || !s.card) return;
  if (s.rafId) {
    cancelAnimationFrame(s.rafId);
    s.rafId = null;
  }
  if (s.kind === 'carousel') {
    s.card.classList.remove('is-animating');
    s.card.style.transition = 'transform 280ms cubic-bezier(0.22, 1, 0.36, 1)';
    s.card.style.transform = 'translate3d(-33.333333%, 0, 0)';
    return;
  }
  s.card.style.transition = 'transform 180ms ease-out';
  s.card.style.transform = 'translate3d(0, 0, 0)';
  if (s.wrapper) s.wrapper.classList.remove('swiping-left', 'swiping-right');
}

document.addEventListener(
  'touchstart',
  (e) => {
    if (!state.session || e.touches.length !== 1) return;
    if (e.target.closest('.drag-handle, button, a, input, textarea, select, label, .modal-backdrop, .leaflet-container, [data-map-canvas], canvas')) {
      return;
    }
    const touch = e.touches[0];

    const carouselTrack = e.target.closest('#navCarouselTrack');
    if (carouselTrack && !carouselAnimating) {
      carouselTrack.style.transition = 'none';
      const viewportW = (carouselTrack.parentElement && carouselTrack.parentElement.clientWidth) || window.innerWidth;
      swipeState = {
        kind: 'carousel',
        card: carouselTrack,
        viewportW,
        startX: touch.clientX,
        startY: touch.clientY,
        startTime: Date.now(),
        dx: 0,
        dy: 0,
        pendingDx: 0,
        rafId: null,
        locked: false,
        cancelled: false,
      };
      return;
    }

    const clientCard = e.target.closest('.client-card');
    if (clientCard) {
      clientCard.style.transition = 'none';
      swipeState = {
        kind: 'client',
        card: clientCard,
        wrapper: clientCard.closest('.swipe-wrapper'),
        id: clientCard.dataset.cardId,
        startX: touch.clientX,
        startY: touch.clientY,
        dx: 0,
        dy: 0,
        pendingDx: 0,
        rafId: null,
        locked: false,
        cancelled: false,
      };
      return;
    }

    const walletCard = e.target.closest('.wallet-card');
    if (walletCard) {
      walletCard.style.transition = 'none';
      swipeState = {
        kind: 'wallet',
        card: walletCard,
        wrapper: walletCard.closest('.wallet-swipe-wrapper'),
        batchType: walletCard.dataset.walletType,
        week: walletCard.dataset.walletWeek,
        startX: touch.clientX,
        startY: touch.clientY,
        dx: 0,
        dy: 0,
        pendingDx: 0,
        rafId: null,
        locked: false,
        cancelled: false,
      };
      return;
    }

    if (e.target.closest('.controls-row') || state.activeTab === 'navigate') return;

    swipeState = { kind: 'tab', startX: touch.clientX, startY: touch.clientY, dx: 0, dy: 0, locked: false, cancelled: false };
  },
  { passive: true }
);

document.addEventListener(
  'touchmove',
  (e) => {
    if (!swipeState || swipeState.cancelled || e.touches.length !== 1) return;
    const touch = e.touches[0];
    const dx = touch.clientX - swipeState.startX;
    const dy = touch.clientY - swipeState.startY;
    swipeState.dy = dy;

    if (swipeState.kind === 'tab') {
      if (!swipeState.locked) {
        if (Math.abs(dy) > 12 && Math.abs(dx) <= Math.abs(dy) * 1.8) {
          swipeState.cancelled = true;
          return;
        }
        if (Math.abs(dx) > 18 && Math.abs(dx) > Math.abs(dy) * 1.8) swipeState.locked = true;
      }
      if (swipeState.locked) swipeState.dx = dx;
      return;
    }

    if (!swipeState.locked) {
      if (Math.abs(dy) > 10 && Math.abs(dx) <= Math.abs(dy) * 2) {
        swipeState.cancelled = true;
        return;
      }
      if (Math.abs(dx) > 14 && Math.abs(dx) > Math.abs(dy) * 2) swipeState.locked = true;
    }

    if (swipeState.locked) {
      let clamped;
      if (swipeState.kind === 'carousel') {
        const groups = groupClientsByBuilding(getClientsForDay(getTodayIndex()));
        const maxDrag = swipeState.viewportW || 360;
        clamped = Math.max(-maxDrag, Math.min(maxDrag, dx));
        const atStart = state.navActiveIdx === 0 && clamped > 0;
        const atEnd = state.navActiveIdx >= groups.length && clamped < 0;
        if (atStart || atEnd) clamped = Math.round(clamped * 0.28);
      } else if (swipeState.kind === 'client') {
        // Only allow swipe-left (Missed) on client cards; Edit is handled via Edit mode
        clamped = Math.max(-140, Math.min(0, dx));
      } else {
        clamped = Math.max(-140, Math.min(140, dx));
      }
      swipeState.dx = clamped;
      swipeState.pendingDx = clamped;
      if (!swipeState.rafId) {
        const s = swipeState;
        s.rafId = requestAnimationFrame(() => {
          s.rafId = null;
          if (s !== swipeState) return;
          if (s.kind === 'carousel') {
            s.card.style.transform = `translate3d(calc(-33.333333% + ${s.pendingDx}px), 0, 0)`;
          } else {
            s.card.style.transform = `translate3d(${s.pendingDx}px, 0, 0)`;
            if (s.wrapper) {
              s.wrapper.classList.toggle('swiping-left', s.pendingDx < -15);
              s.wrapper.classList.toggle('swiping-right', s.pendingDx > 15);
            }
          }
        });
      }
    }
  },
  { passive: true }
);

function finishSwipe() {
  if (!swipeState) return;
  const s = swipeState;
  swipeState = null;

  if (s.kind === 'tab') {
    if (!s.cancelled && s.locked && Math.abs(s.dx) > 70 && Math.abs(s.dx) > Math.abs(s.dy) * 1.8) {
      const idx = TAB_ORDER.indexOf(state.activeTab);
      if (s.dx < -70 && idx < TAB_ORDER.length - 1) setTab(TAB_ORDER[idx + 1], { batchFilter: null });
      else if (s.dx > 70 && idx > 0) setTab(TAB_ORDER[idx - 1], { batchFilter: null });
    }
    return;
  }

  if (s.kind === 'carousel') {
    if (s.rafId) {
      cancelAnimationFrame(s.rafId);
      s.rafId = null;
    }
    const groups = groupClientsByBuilding(getClientsForDay(getTodayIndex()));
    const elapsed = Math.max(1, Date.now() - (s.startTime || Date.now()));
    const velocity = Math.abs(s.dx) / elapsed;
    const threshold = (s.viewportW || 360) * 0.2;
    const shouldAdvance = !s.cancelled && s.locked && (Math.abs(s.dx) > threshold || (Math.abs(s.dx) > 35 && velocity > 0.45));

    if (shouldAdvance && s.dx < 0 && state.navActiveIdx < groups.length) {
      animateCarouselStep(1);
    } else if (shouldAdvance && s.dx > 0 && state.navActiveIdx > 0) {
      animateCarouselStep(-1);
    } else {
      resetCardSwipe(s);
    }
    return;
  }

  resetCardSwipe(s);

  if (!s.cancelled && s.locked && Math.abs(s.dx) > Math.abs(s.dy) * 2) {
    if (s.kind === 'client') {
      lastClientSwipeTs = Date.now();
      if (s.dx < -90) openMissedModal(s.id);
    } else if (s.kind === 'wallet') {
      const label = s.batchType === 'thu' ? 'Thursday Magazines' : 'Monday Magazines';
      if (s.dx < -90) {
        updateMagBatch(s.batchType, s.week, { status: 'postponed', assigned_day: null, delivered_date: null }, t().batchPostponed(label));
      } else if (s.dx > 90) {
        const todayIdx = getTodayIndex();
        updateMagBatch(
          s.batchType,
          s.week,
          { status: 'pending', assigned_day: I18N.en.daysShort[todayIdx], delivered_date: null },
          t().batchAssignedToday(label, t().daysFull[todayIdx])
        );
      }
    }
  }
}

document.addEventListener('touchend', finishSwipe);
document.addEventListener('touchcancel', () => {
  if (!swipeState) return;
  const s = swipeState;
  swipeState = null;
  resetCardSwipe(s);
});

/* ============================================================================
 * DRAG-AND-DROP REORDER
 * ========================================================================== */
let dragState = null;
document.addEventListener('pointerdown', (e) => {
  const handle = e.target.closest('.drag-handle');
  if (!handle) return;
  e.preventDefault();
  const card = handle.closest('.client-card');
  if (!card) return;
  const rect = card.getBoundingClientRect();
  const ghost = card.cloneNode(true);
  ghost.classList.add('drag-ghost', 'dragging');
  ghost.style.top = rect.top + 'px';
  document.body.appendChild(ghost);
  const indicator = document.createElement('div');
  indicator.className = 'drop-indicator';
  dragState = { id: handle.dataset.dragId, ghost, indicator, offsetY: e.clientY - rect.top, targetIndex: null };
  handle.setPointerCapture(e.pointerId);
});

document.addEventListener('pointermove', (e) => {
  if (!dragState) return;
  dragState.ghost.style.top = e.clientY - dragState.offsetY + 'px';
  const routeEl = document.getElementById('routeList');
  if (!routeEl) return;
  const items = Array.from(routeEl.querySelectorAll('.swipe-wrapper'));
  let insertIdx = items.length;
  for (let i = 0; i < items.length; i++) {
    const r = items[i].getBoundingClientRect();
    if (e.clientY < r.top + r.height / 2) {
      insertIdx = i;
      break;
    }
  }
  dragState.targetIndex = insertIdx;
  if (insertIdx < items.length) routeEl.insertBefore(dragState.indicator, items[insertIdx]);
  else routeEl.appendChild(dragState.indicator);
});

document.addEventListener('pointerup', () => {
  if (!dragState) return;
  const { id, ghost, indicator, targetIndex } = dragState;
  ghost.remove();
  indicator.remove();
  dragState = null;
  if (targetIndex !== null) commitClientPosition(id, targetIndex);
});

async function commitClientPosition(clientId, targetVisibleIndex) {
  const visible = getVisibleClientsList().filter((c) => c.id !== clientId);
  const moved = state.clients.find((c) => c.id === clientId);
  if (!moved) return;

  const prev = targetVisibleIndex > 0 ? visible[targetVisibleIndex - 1] : null;
  const next = targetVisibleIndex < visible.length ? visible[targetVisibleIndex] : null;
  let newOrder;
  if (!prev && !next) newOrder = 10;
  else if (!prev) newOrder = Math.max(1, (next.sort_order || 10) - 10);
  else if (!next) newOrder = (prev.sort_order || 0) + 10;
  else newOrder = Math.round(((prev.sort_order || 0) + (next.sort_order || 0)) / 2);

  const needsRespace = (prev && newOrder === prev.sort_order) || (next && newOrder === next.sort_order);
  moved.status = 'active';
  moved.sort_order = newOrder;

  let updates;
  if (needsRespace) {
    const activeSorted = state.clients.filter((c) => c.status === 'active' && c.id !== clientId).sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0));
    const insertPos = prev ? activeSorted.findIndex((c) => c.id === prev.id) + 1 : 0;
    activeSorted.splice(insertPos, 0, moved);
    updates = activeSorted.map((c, idx) => {
      c.sort_order = (idx + 1) * 10;
      return { id: c.id, sort_order: c.sort_order, status: 'active' };
    });
  } else {
    updates = [{ id: moved.id, sort_order: moved.sort_order, status: 'active' }];
  }

  persistCurrentCache();
  render(false);
  showToast(t().orderSaved);
  await mutateOrQueue({ type: 'batchUpdateOrder', updates });
}

/* ============================================================================
 * FLOATING NAV AUTO-HIDE + WAKE LOCK
 * ========================================================================== */
let lastScrollY = window.scrollY;
let scrollTicking = false;
window.addEventListener(
  'scroll',
  () => {
    if (scrollTicking || state.activeTab === 'navigate') return;
    scrollTicking = true;
    requestAnimationFrame(() => {
      const nav = document.getElementById('bottomNav');
      const y = window.scrollY;
      const atBottom = window.innerHeight + y >= document.documentElement.scrollHeight - 40;
      if (y < 40 || atBottom || y < lastScrollY - 8) nav.classList.remove('nav-hidden');
      else if (y > lastScrollY + 18) nav.classList.add('nav-hidden');
      lastScrollY = y;
      scrollTicking = false;
    });
  },
  { passive: true }
);

let wakeLockSentinel = null;
async function acquireWakeLock() {
  if (!('wakeLock' in navigator)) return false;
  try {
    wakeLockSentinel = await navigator.wakeLock.request('screen');
    wakeLockSentinel.addEventListener('release', () => {
      wakeLockSentinel = null;
    });
    return true;
  } catch {
    return false;
  }
}

async function toggleWakeLock() {
  if (!('wakeLock' in navigator)) {
    showToast(t().wakeUnsupported);
    return;
  }
  if (state.wakeLockEnabled) {
    state.wakeLockEnabled = false;
    if (wakeLockSentinel) {
      try { await wakeLockSentinel.release(); } catch {}
      wakeLockSentinel = null;
    }
    renderNavAndHeader();
    showToast(t().wakeOff);
  } else {
    const ok = await acquireWakeLock();
    if (ok) {
      state.wakeLockEnabled = true;
      renderNavAndHeader();
      showToast(t().wakeOn);
    } else {
      showToast(t().wakeUnsupported);
    }
  }
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  // Auto-recover Wake Lock after screen lock or app switch
  if (state.wakeLockEnabled && !wakeLockSentinel) {
    acquireWakeLock();
  }
  // Midnight rollover check: reset selectedDay, navActiveIdx & routeSession if date changed overnight
  const nowDate = todayIso();
  if (nowDate !== state.lastDateIso) {
    state.lastDateIso = nowDate;
    state.selectedDay = getTodayIndex();
    state.navActiveIdx = 0;
    saveTodayNavIdx(0);
    state.routeSession = null;
    state.showDoneMissedList = false;
    if (state.activeRouteId) loadActiveRoute(false, true);
    else render(false);
  }
});

/* ============================================================================
 * GLOBAL CLICK & CHANGE DELEGATION
 * ========================================================================== */
document.addEventListener('click', async (e) => {
  const navBtn = e.target.closest('.nav-item');
  if (navBtn) {
    setTab(navBtn.dataset.tab, { batchFilter: null });
    return;
  }
  if (e.target.closest('[data-start-route]')) {
    await startOrResumeSession();
    return;
  }
  if (e.target.closest('[data-goto-settings]')) {
    setTab('settings');
    return;
  }
  if (e.target.closest('[data-retry-init]')) {
    if (state.session) await onSignedIn(state.session);
    return;
  }
  if (e.target.closest('[data-open-messages]') || e.target.closest('#messagesBellBtn')) {
    setTab('messages');
    return;
  }
  const dayTog = e.target.closest('[data-day-toggle]');
  if (dayTog) {
    const idx = Number(dayTog.dataset.dayToggle);
    const mask = parseDaysMask(document.getElementById('cDays').value);
    mask[idx] = !mask[idx];
    renderDaysPicker(mask);
    return;
  }
  const mapStyleBtn = e.target.closest('[data-set-map-style]');
  if (mapStyleBtn) {
    const nextStyle = navCtrl.setStyleKey(mapStyleBtn.dataset.setMapStyle);
    state.navHud.styleKey = nextStyle;
    render(false);
    return;
  }

  // Navigate tab buttons
  if (e.target.id === 'resetTimerBtn') { await resetActiveSession(); return; }
  if (e.target.id === 'reopenSessionBtn') { await reopenCompletedSession(); return; }
  if (e.target.id === 'toggleDoneMissedBtn') {
    state.showDoneMissedList = !state.showDoneMissedList;
    render(false);
    return;
  }
  if (e.target.id === 'navPrevBldgBtn') { animateCarouselStep(-1); return; }
  if (e.target.id === 'navNextBldgBtn') { animateCarouselStep(1); return; }
  if (e.target.id === 'navFinishRouteBtn') { await finishRouteImmediately(); return; }
  if (e.target.closest('#navRecenterBtn')) { navCtrl.recenter(); return; }
  if (e.target.closest('#navStopsDrawerBtn') || e.target.closest('#navStopCounterBtn')) { openStopsDrawer(); return; }

  const unmissBtn = e.target.closest('[data-nav-unmiss]');
  if (unmissBtn) { unmissClientToday(unmissBtn.dataset.navUnmiss); return; }
  const missBtn = e.target.closest('[data-nav-missed]');
  if (missBtn) { openMissedModal(missBtn.dataset.navMissed); return; }

  const drawerPub = e.target.closest('[data-drawer-pub]');
  if (drawerPub) { state.stopsDrawerPub = drawerPub.dataset.drawerPub; renderStopsDrawerContents(); return; }
  const jumpBldg = e.target.closest('[data-jump-bldg]');
  if (jumpBldg) {
    closeModal('stopsDrawerModal');
    navCtrl.manualSelect(Number(jumpBldg.dataset.jumpBldg));
    return;
  }

  // Clients filters
  const dayBtn = e.target.closest('.day-pill');
  if (dayBtn && dayBtn.dataset.day !== undefined) {
    state.selectedDay = Number(dayBtn.dataset.day);
    state.activeBatchFilter = null;
    const validPubs = getDayPublicationFilters(state.selectedDay);
    if (state.pubFilter !== 'all' && !validPubs.some((p) => p.key === state.pubFilter)) {
      state.pubFilter = 'all';
    }
    render(false);
    return;
  }
  const pubBtn = e.target.closest('[data-pub-filter]');
  if (pubBtn) {
    state.pubFilter = pubBtn.dataset.pubFilter;
    render(false);
    return;
  }
  const viewBatchBtn = e.target.closest('[data-view-batch]');
  if (viewBatchBtn) { setTab('clients', { batchFilter: viewBatchBtn.dataset.viewBatch }); return; }
  if (e.target.id === 'exitBatchFilterBtn') { state.activeBatchFilter = null; render(false); return; }

  const deliverBatchBtn = e.target.closest('[data-deliver-batch]');
  if (deliverBatchBtn) {
    const bt = deliverBatchBtn.dataset.deliverBatch;
    const wk = deliverBatchBtn.dataset.week;
    const lbl = bt === 'thu' ? 'Thursday Magazines' : 'Monday Magazines';
    await updateMagBatch(bt, wk, { status: 'delivered', delivered_date: todayIso(), assigned_day: null }, t().batchMarked(lbl));
    return;
  }

  const placeBtn = e.target.closest('[data-place-id]');
  if (placeBtn) { e.stopPropagation(); openPlaceModal(placeBtn.dataset.placeId); return; }

  const clientCardTap = e.target.closest('.client-card[data-card-id]');
  if (clientCardTap && !e.target.closest('a, button, .drag-handle') && Date.now() - lastClientSwipeTs > 300) {
    const cid = clientCardTap.dataset.cardId;
    if (state.editMode) {
      openClientModal(cid);
    } else {
      state.expandedClientId = state.expandedClientId === cid ? null : cid;
      renderClientsDynamicOnly();
    }
    return;
  }

  const reasonBtn = e.target.closest('.reason-btn');
  if (reasonBtn) {
    state.selectedReason = reasonBtn.dataset.reason;
    document.querySelectorAll('.reason-btn').forEach((b) => b.classList.remove('selected'));
    reasonBtn.classList.add('selected');
    return;
  }

  const langBtn = e.target.closest('[data-set-lang]');
  if (langBtn) {
    state.lang = langBtn.dataset.setLang;
    localStorage.setItem(LS.LANG, state.lang);
    render(false);
    return;
  }

  // Settings actions
  if (e.target.id === 'deleteProfilePhotoBtn') {
    state.profile.photo = '';
    saveProfile();
    render(false);
    showToast(t().photoDeleted);
    return;
  }
  if (e.target.id === 'saveProfileBtn') {
    const inp = document.getElementById('profileNameInput');
    if (inp) {
      const nextName = inp.value.trim();
      state.profile.name = nextName;
      if (state.dbProfile) state.dbProfile.full_name = nextName;
      saveProfile();
      if (state.user && state.user.id) {
        mutateOrQueue({ type: 'updateProfile', payload: { id: state.user.id, full_name: nextName } });
      }
    }
    renderNavAndHeader();
    showToast(t().profileSaved);
    return;
  }
  if (e.target.id === 'addPubBtn') { openPubModal(null); return; }
  const editPubBtn = e.target.closest('[data-edit-pub]');
  if (editPubBtn) { openPubModal(editPubBtn.dataset.editPub); return; }
  const togglePubBtn = e.target.closest('[data-toggle-pub]');
  if (togglePubBtn) { await togglePubActive(togglePubBtn.dataset.togglePub); return; }
  const magRemoveBtn = e.target.closest('[data-mag-remove]');
  if (magRemoveBtn) {
    const idx = Number(magRemoveBtn.dataset.magRemove);
    if (Number.isInteger(idx) && idx >= 0 && idx < state.editingMags.length) {
      state.editingMags.splice(idx, 1);
      renderEditingMagsChips();
    }
    return;
  }
  if (e.target.id === 'cMagAddBtn') {
    const sel = document.getElementById('cMagAddSelect');
    const name = sel && sel.value ? sel.value.trim() : '';
    if (name) {
      const defDay = getDefaultMagDayForName(name) || 'Mon';
      state.editingMags.push({ name, qty: 1, day: defDay });
      renderEditingMagsChips();
    }
    return;
  }
  if (e.target.id === 'openPasteEmailBtn') {
    document.getElementById('pasteEmailInput').value = '';
    document.getElementById('pasteEmailResult').textContent = '';
    openModal('pasteEmailModal');
    return;
  }
  if (e.target.id === 'openCsvImportBtn') {
    state.csvParsed = null;
    document.getElementById('csvFileInput').value = '';
    document.getElementById('csvMappingArea').innerHTML = '';
    document.getElementById('csvImportStatus').textContent = '';
    document.getElementById('csvRunBtn').disabled = true;
    openModal('csvImportModal');
    return;
  }
  if (e.target.id === 'createRouteBtn') {
    const name = document.getElementById('newRouteName').value.trim();
    const toursRaw = document.getElementById('newRouteTours').value.trim();
    if (!name) return;
    const tours = toursRaw ? toursRaw.split(',').map((s) => s.trim()).filter(Boolean) : [];
    try {
      const created = await createRouteRpc({ name, depotTourCodes: tours, language: state.lang });
      state.routes.push(created);
      state.activeRoute = created;
      state.activeRouteId = created.id;
      localStorage.setItem(LS.ACTIVE_ROUTE, created.id);
      showToast(`Route "${created.name}" created!`);
      await loadActiveRoute(true, true);
      setTab('home');
    } catch (err) {
      showToast(`Error: ${err.message}`);
    }
    return;
  }
  if (e.target.id === 'inviteSubBtn') {
    const email = document.getElementById('subEmail').value.trim().toLowerCase();
    const from = document.getElementById('subFrom').value || todayIso();
    const until = document.getElementById('subUntil').value || from;
    if (!email || !state.activeRouteId) return;
    if (until < from) {
      showToast(state.lang === 'fr' ? 'La date de fin doit être ≥ début.' : 'End date cannot be earlier than start date.');
      return;
    }
    try {
      await createRouteDelegation({
        routeId: state.activeRouteId,
        email,
        startDate: from,
        endDate: until,
        createdBy: state.user && state.user.id,
      });
      state.delegations = await fetchRouteDelegations(state.activeRouteId);
      persistCurrentCache();
      render(false);
      showToast(t().delegationAdded(email));
    } catch (err) {
      showToast(`Error: ${err.message}`);
    }
    return;
  }
  const remDeleg = e.target.closest('[data-remove-delegation]');
  if (remDeleg) {
    try {
      await deleteRouteDelegation(remDeleg.dataset.removeDelegation);
      state.delegations = await fetchRouteDelegations(state.activeRouteId);
      persistCurrentCache();
      render(false);
      showToast(t().delegationRevoked);
    } catch (err) {
      showToast(err.message);
    }
    return;
  }
  if (e.target.id === 'forceFullSyncBtn') {
    await loadActiveRoute(true, false);
    return;
  }
  if (e.target.id === 'signOutBtn') {
    await signOut();
    return;
  }
  if (e.target.classList.contains('modal-backdrop')) {
    e.target.classList.remove('open');
  }
});

document.addEventListener('change', async (e) => {
  if (e.target.id === 'routeSwitcher') {
    state.activeRouteId = e.target.value;
    localStorage.setItem(LS.ACTIVE_ROUTE, state.activeRouteId);
    await loadActiveRoute(false, false);
    return;
  }
  if (e.target.id === 'toggleSpoken') { state.riding.spokenArrivals = e.target.checked; saveRiding(); }
  if (e.target.dataset && e.target.dataset.magQty !== undefined) {
    const idx = Number(e.target.dataset.magQty);
    if (state.editingMags[idx]) state.editingMags[idx].qty = Math.max(1, Number(e.target.value) || 1);
  }
  if (e.target.dataset && e.target.dataset.magDay !== undefined) {
    const idx = Number(e.target.dataset.magDay);
    if (state.editingMags[idx]) state.editingMags[idx].day = e.target.value.trim();
  }
});

document.addEventListener('input', (e) => {
  if (e.target.dataset && e.target.dataset.magQty !== undefined) {
    const idx = Number(e.target.dataset.magQty);
    if (state.editingMags[idx]) state.editingMags[idx].qty = Math.max(1, Number(e.target.value) || 1);
  }
  if (e.target.dataset && e.target.dataset.magDay !== undefined) {
    const idx = Number(e.target.dataset.magDay);
    if (state.editingMags[idx]) state.editingMags[idx].day = e.target.value.trim();
  }
});

document.getElementById('stopsDrawerSearch').addEventListener('input', (e) => {
  state.stopsDrawerSearch = e.target.value;
  renderStopsDrawerContents();
});

document.getElementById('wakeLockBtn').addEventListener('click', toggleWakeLock);
document.getElementById('addClientBtn').addEventListener('click', () => openClientModal(null));
document.getElementById('editModeBtn').addEventListener('click', () => {
  state.editMode = !state.editMode;
  if (state.editMode) state.expandedClientId = null;
  showToast(state.editMode ? t().editModeOn : t().editModeOff);
  render(false);
});
document.getElementById('syncBtn').addEventListener('click', () => loadActiveRoute(false, false));

document.getElementById('missedCancelBtn').addEventListener('click', () => closeModal('missedModal'));
document.getElementById('missedConfirmBtn').addEventListener('click', confirmMissed);
document.getElementById('clientCancelBtn').addEventListener('click', () => closeModal('clientModal'));
document.getElementById('clientSaveBtn').addEventListener('click', saveClientFromModal);
document.getElementById('stopClientBtn').addEventListener('click', stopEditingClient);
document.getElementById('pubCancelBtn').addEventListener('click', () => closeModal('pubModal'));
document.getElementById('pubSaveBtn').addEventListener('click', savePubFromModal);
document.getElementById('placeCancelBtn').addEventListener('click', () => closeModal('placeModal'));
document.getElementById('placeConfirmBtn').addEventListener('click', () => {
  const idx = Number(document.getElementById('placeSelect').value) || 0;
  const id = state.placeClientId;
  closeModal('placeModal');
  if (id) commitClientPosition(id, idx);
});
document.getElementById('stopsDrawerCloseBtn').addEventListener('click', () => closeModal('stopsDrawerModal'));
document.getElementById('pasteEmailCancelBtn').addEventListener('click', () => closeModal('pasteEmailModal'));
document.getElementById('csvCancelBtn').addEventListener('click', () => closeModal('csvImportModal'));

document.getElementById('pasteEmailRunBtn').addEventListener('click', async () => {
  const raw = document.getElementById('pasteEmailInput').value.trim();
  const resEl = document.getElementById('pasteEmailResult');
  if (!raw || !state.activeRoute) return;
  resEl.textContent = 'Parsing & syncing to Supabase…';
  try {
    const sum = await parseAndApplyPastedEmail({ rawText: raw, route: state.activeRoute, existingClients: state.clients });
    resEl.textContent = `Done: ${sum.newSubs} new, ${sum.stops} stopped, ${sum.mondeUpdated} Le Monde updated, ${sum.messages} messages${sum.mairieCount !== null ? `, Mairie=${sum.mairieCount}` : ''}.`;
    await loadActiveRoute(true, true);
  } catch (err) {
    resEl.textContent = `Error: ${err.message}`;
  }
});

window.addEventListener('online', () => {
  renderNavAndHeader();
  if (state.activeRouteId) loadActiveRoute(false, true);
});
window.addEventListener('offline', renderNavAndHeader);

/* ============================================================================
 * SERVICE WORKER AUTO-UPDATE + BOOT
 * ========================================================================== */
try {
  history.replaceState({ tab: 'home', batchFilter: null }, '');
} catch {}

if ('serviceWorker' in navigator) {
  const hadController = Boolean(navigator.serviceWorker.controller);
  let swReloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || swReloading) return;
    swReloading = true;
    window.location.reload();
  });

  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('./sw.js')
      .then((reg) => {
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') reg.update().catch(() => {});
        });
      })
      .catch(() => {});
  });
}

sb.auth.onAuthStateChange((event, session) => {
  if (event === 'SIGNED_OUT' || !session) {
    if (timerInterval) {
      clearInterval(timerInterval);
      timerInterval = null;
    }
    navCtrl.unmount();
    state.session = null;
    state.user = null;
    state.initError = null;
    state.routes = [];
    state.activeRoute = null;
    render(true);
  } else if (event === 'SIGNED_IN' || event === 'INITIAL_SESSION') {
    if (!state.session || state.session.user.id !== session.user.id) {
      onSignedIn(session).catch((err) => {
        console.error('Auth state init error:', err);
        state.initError = (err && err.message) || 'Sign-in initialization failed.';
        render(true);
      });
    }
  }
});

getCurrentSession()
  .then((session) => {
    if (session) return onSignedIn(session);
    render(true);
  })
  .catch((err) => {
    console.error('Session restore error:', err);
    render(true);
  });
