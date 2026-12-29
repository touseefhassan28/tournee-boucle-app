// Live MapLibre GL JS + OpenFreeMap Navigate View with Same-Building Visual Grouping,
// Independent Per-Client Delivered/Missed Status, Live GPS + ~25m Auto-Advance, & Offline Compass

const MAP_STYLES = {
  dark: 'https://tiles.openfreemap.org/styles/fiord',
  liberty: 'https://tiles.openfreemap.org/styles/liberty',
};

let maplibreglPromise = null;
function loadMapLibre() {
  if (!maplibreglPromise) {
    maplibreglPromise = import('https://unpkg.com/maplibre-gl@^6.3.0/dist/maplibre-gl.mjs').catch(() => null);
  }
  return maplibreglPromise;
}

export function haversineMeters(lat1, lng1, lat2, lng2) {
  const R = 6371000;
  const toRad = (v) => (v * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function bearingDegrees(lat1, lng1, lat2, lng2) {
  const toRad = (v) => (v * Math.PI) / 180;
  const toDeg = (v) => (v * 180) / Math.PI;
  const y = Math.sin(toRad(lng2 - lng1)) * Math.cos(toRad(lat2));
  const x = Math.cos(toRad(lat1)) * Math.sin(toRad(lat2)) - Math.sin(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.cos(toRad(lng2 - lng1));
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

export function computeRouteDistanceKm(groups) {
  let meters = 0;
  let prev = null;
  for (const g of groups) {
    if (g.lat != null && g.lng != null) {
      if (prev) meters += haversineMeters(prev.lat, prev.lng, g.lat, g.lng);
      prev = { lat: g.lat, lng: g.lng };
    }
  }
  return (meters / 1000).toFixed(1);
}

export function groupClientsByBuilding(clients) {
  const groups = [];
  const byKey = new Map();
  for (const c of clients) {
    const key = (c.building_key && c.building_key.trim()) || `${String(c.street || '').toLowerCase().trim()}|${String(c.number || '').toLowerCase().trim()}`;
    if (!key || key === '|') {
      groups.push({ key: `single_${c.id}`, street: c.street, number: c.number, door_code: c.door_code, lat: c.lat, lng: c.lng, clients: [c] });
      continue;
    }
    let grp = byKey.get(key);
    if (!grp) {
      grp = { key, street: c.street, number: c.number, door_code: c.door_code || '', lat: c.lat, lng: c.lng, clients: [] };
      byKey.set(key, grp);
      groups.push(grp);
    }
    if (!grp.door_code && c.door_code) grp.door_code = c.door_code;
    if (grp.lat == null && c.lat != null) { grp.lat = c.lat; grp.lng = c.lng; }
    grp.clients.push(c);
  }
  return groups;
}

export class NavigateController {
  constructor(hooks) {
    this.hooks = hooks;
    this.map = null;
    this.maplibregl = null;
    this.markers = [];
    this.userMarker = null;
    this.watchId = null;
    this.currentPos = null;
    this.styleKey = localStorage.getItem('tb_map_style') || 'dark';
    this.mapUnavailable = false;
    this.activeIndex = 0;
    this.lastAutoSpokenKey = null;
    this.manualOverrideUntil = 0;
  }

  async mount(containerEl, activeIndex = 0) {
    this.activeIndex = activeIndex;
    this.startGps();

    const ml = await loadMapLibre();
    if (!ml || !navigator.onLine) {
      this.mapUnavailable = true;
      this.hooks.onUpdateHud(this.getHudState());
      return;
    }
    this.maplibregl = ml;
    this.mapUnavailable = false;

    const groups = this.hooks.getGroups();
    const firstWithCoords = groups.find((g) => g.lat != null && g.lng != null);
    const defaultCenter = (window.APP_CONFIG && window.APP_CONFIG.DEFAULT_CENTER) || [6.0241, 47.2378];
    const center = firstWithCoords ? [firstWithCoords.lng, firstWithCoords.lat] : defaultCenter;

    if (this.map) { this.map.remove(); this.map = null; }

    try {
      this.map = new ml.Map({
        container: containerEl,
        style: MAP_STYLES[this.styleKey] || MAP_STYLES.dark,
        center,
        zoom: (window.APP_CONFIG && window.APP_CONFIG.DEFAULT_ZOOM) || 15,
        attributionControl: false,
      });
      this.map.on('error', () => {
        if (!navigator.onLine) { this.mapUnavailable = true; this.hooks.onUpdateHud(this.getHudState()); }
      });
      this.map.on('load', () => { this.renderPins(); this.focusBuilding(this.activeIndex, false); });
    } catch {
      this.mapUnavailable = true;
      this.hooks.onUpdateHud(this.getHudState());
    }
  }

  unmount() {
    this.stopGps();
    this.clearMarkers();
    if (this.userMarker) { this.userMarker.remove(); this.userMarker = null; }
    if (this.map) { this.map.remove(); this.map = null; }
  }

  toggleStyle() {
    this.styleKey = this.styleKey === 'dark' ? 'liberty' : 'dark';
    localStorage.setItem('tb_map_style', this.styleKey);
    if (this.map) {
      this.map.setStyle(MAP_STYLES[this.styleKey]);
      this.map.once('styledata', () => this.renderPins());
    }
    return this.styleKey;
  }

  clearMarkers() { this.markers.forEach((m) => m.remove()); this.markers = []; }

  renderPins() {
    if (!this.map || !this.maplibregl) return;
    this.clearMarkers();
    const groups = this.hooks.getGroups();
    groups.forEach((g, idx) => {
      if (g.lat == null || g.lng == null) return;
      const el = document.createElement('div');
      const allDone = g.clients.every((c) => this.hooks.getClientStatus(c.id) === 'delivered');
      const anyMissed = g.clients.some((c) => this.hooks.getClientStatus(c.id) === 'missed');
      const anyMag = g.clients.some((c) => this.hooks.hasMagToday(c));
      el.className = 'map-pin-marker';
      if (idx === this.activeIndex) el.classList.add('active');
      else if (anyMissed) el.classList.add('missed');
      else if (allDone) el.classList.add('done');
      else if (anyMag) el.classList.add('mag');
      el.textContent = String(idx + 1);
      el.addEventListener('click', (ev) => { ev.stopPropagation(); this.manualSelect(idx); });
      const marker = new this.maplibregl.Marker({ element: el }).setLngLat([g.lng, g.lat]).addTo(this.map);
      this.markers.push(marker);
    });
  }

  manualSelect(idx) {
    this.manualOverrideUntil = Date.now() + 25000;
    this.focusBuilding(idx, true);
    this.hooks.onSelectIndex(idx);
  }

  focusBuilding(idx, animate = true) {
    const groups = this.hooks.getGroups();
    if (!groups.length) return;
    this.activeIndex = Math.max(0, Math.min(groups.length - 1, idx));
    const g = groups[this.activeIndex];
    this.renderPins();
    if (this.map && g && g.lat != null && g.lng != null) {
      const settings = this.hooks.getSettings();
      const bearing = settings.mapTurnsWithMe && this.currentPos && this.currentPos.heading != null ? this.currentPos.heading : 0;
      const opts = { center: [g.lng, g.lat], zoom: Math.max(this.map.getZoom(), 16.5), bearing };
      if (animate) this.map.easeTo({ ...opts, duration: 350 });
      else this.map.jumpTo(opts);
    }
    this.hooks.onUpdateHud(this.getHudState());
  }

  recenter() {
    if (this.map && this.currentPos) {
      const settings = this.hooks.getSettings();
      this.map.easeTo({
        center: [this.currentPos.lng, this.currentPos.lat],
        zoom: 17,
        bearing: settings.mapTurnsWithMe && this.currentPos.heading != null ? this.currentPos.heading : 0,
        duration: 350,
      });
    } else {
      this.focusBuilding(this.activeIndex, true);
    }
  }

  startGps() {
    if (!('geolocation' in navigator) || this.watchId !== null) return;
    this.watchId = navigator.geolocation.watchPosition(
      (pos) => {
        const { latitude: lat, longitude: lng, heading } = pos.coords;
        this.currentPos = { lat, lng, heading: Number.isFinite(heading) ? heading : null };
        if (this.map && this.maplibregl) {
          if (!this.userMarker) {
            const dot = document.createElement('div');
            dot.className = 'user-gps-dot';
            this.userMarker = new this.maplibregl.Marker({ element: dot }).setLngLat([lng, lat]).addTo(this.map);
          } else this.userMarker.setLngLat([lng, lat]);
          const settings = this.hooks.getSettings();
          if (settings.mapTurnsWithMe && this.currentPos.heading != null) this.map.easeTo({ bearing: this.currentPos.heading, duration: 300 });
        }
        this.checkAutoAdvance();
        this.hooks.onUpdateHud(this.getHudState());
      },
      () => this.hooks.onUpdateHud(this.getHudState()),
      { enableHighAccuracy: true, maximumAge: 3000, timeout: 15000 }
    );
  }

  stopGps() {
    if (this.watchId !== null && 'geolocation' in navigator) {
      navigator.geolocation.clearWatch(this.watchId);
      this.watchId = null;
    }
  }

  checkAutoAdvance() {
    const settings = this.hooks.getSettings();
    if (!settings.autoAdvance || !this.currentPos || Date.now() < this.manualOverrideUntil) return;
    const groups = this.hooks.getGroups();
    if (!groups.length) return;
    let nearestIdx = -1;
    let nearestDist = Infinity;
    groups.forEach((g, idx) => {
      if (g.lat == null || g.lng == null) return;
      if (g.clients.every((c) => this.hooks.getClientStatus(c.id) !== 'todo')) return;
      const d = haversineMeters(this.currentPos.lat, this.currentPos.lng, g.lat, g.lng);
      if (d < nearestDist) { nearestDist = d; nearestIdx = idx; }
    });
    if (nearestIdx !== -1 && nearestDist <= 25) {
      const target = groups[nearestIdx];
      if (nearestIdx !== this.activeIndex) { this.focusBuilding(nearestIdx, true); this.hooks.onSelectIndex(nearestIdx); }
      if (settings.spokenArrivals && this.lastAutoSpokenKey !== target.key) {
        this.lastAutoSpokenKey = target.key;
        this.hooks.onSpeak(target);
      }
    }
  }

  getHudState() {
    const groups = this.hooks.getGroups();
    const active = groups[this.activeIndex] || null;
    let distanceMeters = null;
    let bearing = 0;
    if (this.currentPos && active && active.lat != null && active.lng != null) {
      distanceMeters = Math.round(haversineMeters(this.currentPos.lat, this.currentPos.lng, active.lat, active.lng));
      bearing = Math.round(bearingDegrees(this.currentPos.lat, this.currentPos.lng, active.lat, active.lng));
    }
    return { hasGps: Boolean(this.currentPos), mapUnavailable: this.mapUnavailable || !navigator.onLine, distanceMeters, bearing, styleKey: this.styleKey };
  }
}
