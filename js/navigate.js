// Live MapLibre GL JS + OpenFreeMap Navigate View with Ordered Route Polyline,
// Smart Numbered Stop Pins, Auto-Hide Card on Map Pan/Zoom, Live GPS + ~25m Auto-Advance, & Offline Compass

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
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function bearingDegrees(lat1, lng1, lat2, lng2) {
  const toRad = (v) => (v * Math.PI) / 180;
  const toDeg = (v) => (v * 180) / Math.PI;
  const y = Math.sin(toRad(lng2 - lng1)) * Math.cos(toRad(lat2));
  const x =
    Math.cos(toRad(lat1)) * Math.sin(toRad(lat2)) -
    Math.sin(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.cos(toRad(lng2 - lng1));
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

export function isValidCoord(lat, lng) {
  const a = Number(lat);
  const b = Number(lng);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return false;
  if (Math.abs(a) > 90 || Math.abs(b) > 180) return false;
  if (a === 0 && b === 0) return false;
  return true;
}

export function computeRouteDistanceKm(groups) {
  let meters = 0;
  let prev = null;
  for (const g of groups) {
    if (isValidCoord(g.lat, g.lng)) {
      if (prev) meters += haversineMeters(prev.lat, prev.lng, Number(g.lat), Number(g.lng));
      prev = { lat: Number(g.lat), lng: Number(g.lng) };
    }
  }
  return (meters / 1000).toFixed(1);
}

/**
 * Group clients sharing the same building_key (visual ONLY).
 * Every client inside group.clients keeps its own independent status, pills, and actions.
 */
export function groupClientsByBuilding(clients) {
  const groups = [];
  const byKey = new Map();

  for (const c of clients) {
    const key =
      (c.building_key && c.building_key.trim()) ||
      `${String(c.street || '').toLowerCase().trim()}|${String(c.number || '').toLowerCase().trim()}`;
    if (!key || key === '|') {
      groups.push({
        key: `single_${c.id}`,
        street: c.street,
        number: c.number,
        door_code: c.door_code,
        lat: c.lat,
        lng: c.lng,
        clients: [c],
      });
      continue;
    }
    let grp = byKey.get(key);
    if (!grp) {
      grp = {
        key,
        street: c.street,
        number: c.number,
        door_code: c.door_code || '',
        lat: c.lat,
        lng: c.lng,
        clients: [],
      };
      byKey.set(key, grp);
      groups.push(grp);
    }
    if (!grp.door_code && c.door_code) grp.door_code = c.door_code;
    if (grp.lat == null && c.lat != null) {
      grp.lat = c.lat;
      grp.lng = c.lng;
    }
    grp.clients.push(c);
  }
  return groups;
}

const EMPTY_FC = { type: 'FeatureCollection', features: [] };

export class NavigateController {
  constructor(hooks) {
    this.hooks = hooks; // { getGroups, getClientStatus, hasMagToday, getSettings, onSelectIndex, onSpeak, onUpdateHud, onMapInteracting }
    this.map = null;
    this.containerEl = null;
    this.maplibregl = null;
    this.markerMap = new Map(); // idx -> { marker, el }
    this.markerRouteSig = '';
    this.userMarker = null;
    this.watchId = null;
    this.currentPos = null; // { lat, lng, heading }
    this.styleKey = localStorage.getItem('tb_map_style') || 'dark';
    this.mapUnavailable = false;
    this.activeIndex = 0;
    this.lastAutoSpokenKey = null;
    this.manualOverrideUntil = 0;
    this.isPannedAway = false;
    this.activeTouchCount = 0;
    this.restoreCardTimer = null;
    this._onTouchStart = null;
    this._onTouchEnd = null;
    this.turnCue = null;
    this.lastRouteFetch = { key: null, ts: 0, lat: null, lng: null };
    this.routeAbort = null;
  }

  async mount(containerEl, activeIndex = 0) {
    this.containerEl = containerEl;
    this.activeIndex = activeIndex;
    this.isPannedAway = false;
    this.activeTouchCount = 0;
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

    if (this.map) {
      this.map.remove();
      this.map = null;
    }

    try {
      this.map = new ml.Map({
        container: containerEl,
        style: MAP_STYLES[this.styleKey] || MAP_STYLES.dark,
        center,
        zoom: (window.APP_CONFIG && window.APP_CONFIG.DEFAULT_ZOOM) || 15,
        attributionControl: false,
      });

      this.bindInteractionAutoHide(containerEl);

      this.map.on('error', () => {
        if (!navigator.onLine) {
          this.mapUnavailable = true;
          this.hooks.onUpdateHud(this.getHudState());
        }
      });

      this.map.on('zoomend', () => {
        this.renderPins(false);
      });

      this.map.on('moveend', () => {
        this.updatePannedAwayState();
        this.scheduleCardRestore();
      });

      this.map.on('dragstart', () => this.hideCardForMapInteraction());
      this.map.on('zoomstart', () => this.hideCardForMapInteraction());

      this.map.on('styledata', () => {
        this.ensureRouteLayers();
        this.updateRoutePolylines();
      });

      this.map.on('load', () => {
        this.ensureRouteLayers();
        this.renderPins(true);
        this.focusBuilding(this.activeIndex, false);
      });
    } catch {
      this.mapUnavailable = true;
      this.hooks.onUpdateHud(this.getHudState());
    }
  }

  bindInteractionAutoHide(containerEl) {
    this.unbindInteractionAutoHide();
    this._onTouchStart = (ev) => {
      this.activeTouchCount = ev.touches ? ev.touches.length : 1;
      this.hideCardForMapInteraction();
    };
    this._onTouchEnd = (ev) => {
      this.activeTouchCount = ev.touches ? ev.touches.length : 0;
      if (this.activeTouchCount === 0) this.scheduleCardRestore();
    };
    containerEl.addEventListener('touchstart', this._onTouchStart, { passive: true });
    containerEl.addEventListener('touchend', this._onTouchEnd, { passive: true });
    containerEl.addEventListener('touchcancel', this._onTouchEnd, { passive: true });
  }

  unbindInteractionAutoHide() {
    if (this.restoreCardTimer) {
      clearTimeout(this.restoreCardTimer);
      this.restoreCardTimer = null;
    }
    if (this.containerEl && this._onTouchStart) {
      this.containerEl.removeEventListener('touchstart', this._onTouchStart);
      this.containerEl.removeEventListener('touchend', this._onTouchEnd);
      this.containerEl.removeEventListener('touchcancel', this._onTouchEnd);
    }
    this._onTouchStart = null;
    this._onTouchEnd = null;
  }

  hideCardForMapInteraction() {
    if (this.restoreCardTimer) {
      clearTimeout(this.restoreCardTimer);
      this.restoreCardTimer = null;
    }
    if (this.hooks.onMapInteracting) this.hooks.onMapInteracting(true);
  }

  scheduleCardRestore() {
    if (this.activeTouchCount > 0) return;
    if (this.restoreCardTimer) clearTimeout(this.restoreCardTimer);
    this.restoreCardTimer = setTimeout(() => {
      this.restoreCardTimer = null;
      if (this.activeTouchCount === 0 && this.hooks.onMapInteracting) {
        this.hooks.onMapInteracting(false);
      }
    }, 600);
  }

  unmount() {
    this.unbindInteractionAutoHide();
    if (this.routeAbort) {
      try { this.routeAbort.abort(); } catch {}
      this.routeAbort = null;
    }
    this.turnCue = null;
    this.stopGps();
    this.clearMarkers();
    if (this.userMarker) {
      this.userMarker.remove();
      this.userMarker = null;
    }
    if (this.map) {
      this.map.remove();
      this.map = null;
    }
    this.containerEl = null;
  }

  toggleStyle() {
    return this.setStyleKey(this.styleKey === 'dark' ? 'liberty' : 'dark');
  }

  setStyleKey(nextKey) {
    if (nextKey !== 'dark' && nextKey !== 'liberty') return this.styleKey;
    if (this.styleKey === nextKey) return this.styleKey;
    this.styleKey = nextKey;
    localStorage.setItem('tb_map_style', this.styleKey);
    if (this.map) {
      this.map.setStyle(MAP_STYLES[this.styleKey]);
      this.map.once('styledata', () => {
        this.ensureRouteLayers();
        this.updateRoutePolylines();
        this.renderPins(true);
      });
    }
    return this.styleKey;
  }

  ensureRouteLayers() {
    if (!this.map) return;
    try {
      if (!this.map.getStyle()) return;

      if (!this.map.getSource('route-passed')) {
        this.map.addSource('route-passed', { type: 'geojson', data: EMPTY_FC });
        this.map.addLayer({
          id: 'route-passed-line',
          type: 'line',
          source: 'route-passed',
          layout: { 'line-join': 'round', 'line-cap': 'round' },
          paint: { 'line-color': '#94A3B8', 'line-width': 4, 'line-opacity': 0.45 },
        });
      }

      if (!this.map.getSource('route-remaining')) {
        this.map.addSource('route-remaining', { type: 'geojson', data: EMPTY_FC });
        this.map.addLayer({
          id: 'route-remaining-line',
          type: 'line',
          source: 'route-remaining',
          layout: { 'line-join': 'round', 'line-cap': 'round' },
          paint: { 'line-color': '#3B82F6', 'line-width': 4.5, 'line-opacity': 0.9 },
        });
      }

      if (!this.map.getSource('route-approach')) {
        this.map.addSource('route-approach', { type: 'geojson', data: EMPTY_FC });
        this.map.addLayer({
          id: 'route-approach-line',
          type: 'line',
          source: 'route-approach',
          layout: { 'line-join': 'round', 'line-cap': 'round' },
          paint: {
            'line-color': '#38BDF8',
            'line-width': 3.5,
            'line-opacity': 0.95,
            'line-dasharray': [1.5, 2.2],
          },
        });
      }
    } catch {
      // Style still initializing; will retry on styledata / load
    }
  }

  updateRoutePolylines() {
    if (!this.map) return;
    this.ensureRouteLayers();
    if (!this.map.getSource('route-remaining')) return;

    const groups = this.hooks.getGroups();
    const passedCoords = [];
    const remainingCoords = [];
    let skipped = 0;

    groups.forEach((g, idx) => {
      if (!isValidCoord(g.lat, g.lng)) {
        skipped++;
        return;
      }
      const lat = Number(g.lat);
      const lng = Number(g.lng);
      if (lat < 20 && lng > 40) {
        console.warn(`Navigate: possibly inverted coords on stop ${idx + 1} (${g.street}): [${lng}, ${lat}]`);
      }
      const pt = [lng, lat];
      if (idx <= this.activeIndex) passedCoords.push(pt);
      if (idx >= this.activeIndex) remainingCoords.push(pt);
    });

    if (skipped > 0 && skipped === groups.length && !this._warnedNoCoords) {
      this._warnedNoCoords = true;
      console.warn(`Navigate: ${skipped}/${groups.length} stops have no lat/lng coordinates yet.`);
    }

    const mkLine = (coords) =>
      coords.length >= 2
        ? { type: 'FeatureCollection', features: [{ type: 'Feature', geometry: { type: 'LineString', coordinates: coords }, properties: {} }] }
        : EMPTY_FC;

    this.map.getSource('route-passed').setData(mkLine(passedCoords));
    this.map.getSource('route-remaining').setData(mkLine(remainingCoords));

    const active = groups[this.activeIndex];
    const approachCoords =
      this.currentPos && active && isValidCoord(active.lat, active.lng)
        ? [
            [this.currentPos.lng, this.currentPos.lat],
            [Number(active.lng), Number(active.lat)],
          ]
        : [];
    this.map.getSource('route-approach').setData(mkLine(approachCoords));
  }

  clearMarkers() {
    this.markerMap.forEach(({ marker }) => marker.remove());
    this.markerMap.clear();
    this.markerRouteSig = '';
  }

  applyMarkerClasses(el, g, idx) {
    const anyMissed = g.clients.some((c) => this.hooks.getClientStatus(c.id) === 'missed');
    const allDone = g.clients.every((c) => this.hooks.getClientStatus(c.id) === 'delivered');
    const anyMag = g.clients.some((c) => this.hooks.hasMagToday(c));
    const zoom = this.map ? this.map.getZoom() : 15;

    const isActive = idx === this.activeIndex;
    const isUpcoming = idx === this.activeIndex + 1 || idx === this.activeIndex + 2;
    const showNumber = isActive || isUpcoming || zoom >= 15.5;

    el.className = 'map-pin-marker';
    if (isActive) el.classList.add('active');
    else if (isUpcoming) el.classList.add('upcoming');
    else if (!showNumber) el.classList.add('compact');

    if (anyMissed) el.classList.add('missed');
    else if (allDone || idx < this.activeIndex) el.classList.add('done');
    else if (anyMag && !isActive) el.classList.add('mag');

    el.textContent = showNumber ? String(idx + 1) : '';
  }

  renderPins(forceRebuild = false) {
    if (!this.map || !this.maplibregl) return;

    const groups = this.hooks.getGroups();
    const sig = groups.map((g, i) => `${i}:${g.key}:${g.lat ?? ''},${g.lng ?? ''}`).join('|');

    if (!forceRebuild && sig === this.markerRouteSig && this.markerMap.size > 0) {
      groups.forEach((g, idx) => {
        const entry = this.markerMap.get(idx);
        if (entry) this.applyMarkerClasses(entry.el, g, idx);
      });
      this.updateRoutePolylines();
      return;
    }

    this.clearMarkers();
    this.markerRouteSig = sig;

    groups.forEach((g, idx) => {
      if (!isValidCoord(g.lat, g.lng)) return;
      const el = document.createElement('div');
      this.applyMarkerClasses(el, g, idx);

      el.addEventListener('click', (ev) => {
        ev.stopPropagation();
        this.manualSelect(idx);
      });

      const marker = new this.maplibregl.Marker({ element: el })
        .setLngLat([Number(g.lng), Number(g.lat)])
        .addTo(this.map);
      this.markerMap.set(idx, { marker, el });
    });

    this.updateRoutePolylines();
  }

  manualSelect(idx) {
    this.manualOverrideUntil = Date.now() + 25000; // Manual swipe/tap overrides auto-advance for 25s
    this.focusBuilding(idx, true);
    this.hooks.onSelectIndex(idx);
  }

  focusBuilding(idx, animate = true) {
    const groups = this.hooks.getGroups();
    if (!groups.length) return;
    this.activeIndex = Math.max(0, Math.min(groups.length - 1, idx));
    const g = groups[this.activeIndex];
    this.renderPins(false);
    this.updateRoutePolylines();

    if (this.map && g && g.lat != null && g.lng != null) {
      const settings = this.hooks.getSettings();
      const bearing =
        settings.mapTurnsWithMe && this.currentPos && this.currentPos.heading != null
          ? this.currentPos.heading
          : 0;
      const opts = { center: [g.lng, g.lat], zoom: Math.max(this.map.getZoom(), 16.5), bearing };
      if (animate) this.map.easeTo({ ...opts, duration: 350 });
      else this.map.jumpTo(opts);
    }
    this.updatePannedAwayState();
    this.maybeFetchTurnByTurn();
    this.hooks.onUpdateHud(this.getHudState());
  }

  updatePannedAwayState() {
    if (!this.map || !this.currentPos) {
      this.isPannedAway = false;
      return;
    }
    const c = this.map.getCenter();
    const dist = haversineMeters(c.lat, c.lng, this.currentPos.lat, this.currentPos.lng);
    const next = dist > 35;
    if (next !== this.isPannedAway) {
      this.isPannedAway = next;
      this.hooks.onUpdateHud(this.getHudState());
    }
  }

  recenter() {
    if (this.map && this.currentPos) {
      this.isPannedAway = false;
      const settings = this.hooks.getSettings();
      this.map.easeTo({
        center: [this.currentPos.lng, this.currentPos.lat],
        zoom: 17,
        bearing: settings.mapTurnsWithMe && this.currentPos.heading != null ? this.currentPos.heading : 0,
        duration: 350,
      });
      this.hooks.onUpdateHud(this.getHudState());
    } else {
      this.focusBuilding(this.activeIndex, true);
    }
  }

  startGps() {
    if (!('geolocation' in navigator) || this.watchId !== null) return;
    this.watchId = navigator.geolocation.watchPosition(
      (pos) => {
        const { latitude: lat, longitude: lng, heading, speed } = pos.coords;
        const prevPos = this.currentPos;
        const movedFromPrev = prevPos ? haversineMeters(prevPos.lat, prevPos.lng, lat, lng) : 0;
        const isMoving =
          (Number.isFinite(speed) && speed >= 0.4) || movedFromPrev >= 2.5;
        this.currentPos = {
          lat,
          lng,
          heading: Number.isFinite(heading) ? heading : null,
          isMoving,
        };

        if (this.map && this.maplibregl) {
          if (!this.userMarker) {
            const dot = document.createElement('div');
            dot.className = 'user-gps-dot';
            this.userMarker = new this.maplibregl.Marker({ element: dot })
              .setLngLat([lng, lat])
              .addTo(this.map);
          } else {
            this.userMarker.setLngLat([lng, lat]);
          }
          const settings = this.hooks.getSettings();
          if (settings.mapTurnsWithMe && this.currentPos.heading != null) {
            this.map.easeTo({ bearing: this.currentPos.heading, duration: 300 });
          }
          this.updateRoutePolylines();
          this.updatePannedAwayState();
        }

        this.checkAutoAdvance();
        this.maybeFetchTurnByTurn();
        this.hooks.onUpdateHud(this.getHudState());
      },
      () => {
        // GPS denied or unavailable -> clear position & turn cue so banner auto-hides
        this.currentPos = null;
        this.turnCue = null;
        this.hooks.onUpdateHud(this.getHudState());
      },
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
      if (idx < this.activeIndex) return;
      const d = haversineMeters(this.currentPos.lat, this.currentPos.lng, g.lat, g.lng);
      if (d < nearestDist) {
        nearestDist = d;
        nearestIdx = idx;
      }
    });

    if (nearestIdx !== -1 && nearestDist <= 25) {
      const target = groups[nearestIdx];
      if (nearestIdx !== this.activeIndex) {
        this.focusBuilding(nearestIdx, true);
        this.hooks.onSelectIndex(nearestIdx);
      }
      if (settings.spokenArrivals && this.lastAutoSpokenKey !== target.key) {
        this.lastAutoSpokenKey = target.key;
        this.hooks.onSpeak(target);
      }
    }
  }

  async maybeFetchTurnByTurn() {
    const groups = this.hooks.getGroups();
    const active = groups[this.activeIndex] || null;
    // Hide banner when GPS is unavailable, offline, stationary, or stop has no coords
    if (!this.currentPos || !this.currentPos.isMoving || !navigator.onLine || !active || !isValidCoord(active.lat, active.lng)) {
      if (this.turnCue) {
        this.turnCue = null;
        this.hooks.onUpdateHud(this.getHudState());
      }
      return;
    }

    const now = Date.now();
    const sameStop = this.lastRouteFetch.key === active.key;
    const moved =
      this.lastRouteFetch.lat != null
        ? haversineMeters(this.currentPos.lat, this.currentPos.lng, this.lastRouteFetch.lat, this.lastRouteFetch.lng)
        : Infinity;

    // Immediately clear stale cue from a previous stop so it never sticks across stops
    if (!sameStop && this.turnCue && this.turnCue.stopKey !== active.key) {
      this.turnCue = null;
      this.hooks.onUpdateHud(this.getHudState());
    }

    if (sameStop && now - this.lastRouteFetch.ts < 10000 && moved < 15) return;

    this.lastRouteFetch = { key: active.key, ts: now, lat: this.currentPos.lat, lng: this.currentPos.lng };
    const reqKey = active.key;
    if (this.routeAbort) {
      try { this.routeAbort.abort(); } catch {}
    }
    const ctrl = new AbortController();
    this.routeAbort = ctrl;
    const timer = setTimeout(() => ctrl.abort(), 4000);

    try {
      const url = `https://router.project-osrm.org/route/v1/foot/${this.currentPos.lng},${this.currentPos.lat};${Number(active.lng)},${Number(active.lat)}?steps=true&overview=false`;
      const res = await fetch(url, { signal: ctrl.signal });
      clearTimeout(timer);
      if (!res.ok) {
        this.turnCue = null;
        this.hooks.onUpdateHud(this.getHudState());
        return;
      }
      const data = await res.json();
      // Ignore stale response if active stop changed while request was in flight
      const currentGroups = this.hooks.getGroups();
      const currentActive = currentGroups[this.activeIndex];
      if (!currentActive || currentActive.key !== reqKey) return;

      const route = data && data.routes && data.routes[0];
      const leg = route && route.legs && route.legs[0];
      const steps = leg && Array.isArray(leg.steps) ? leg.steps : [];
      if (!steps.length || !Number.isFinite(route.distance)) {
        this.turnCue = null;
        this.hooks.onUpdateHud(this.getHudState());
        return;
      }

      const step = steps.length > 1 && steps[0].maneuver && steps[0].maneuver.type === 'depart' && (steps[0].distance || 0) < 10
        ? steps[1]
        : steps[0];
      const m = step.maneuver || {};
      const type = String(m.type || '');
      const mod = String(m.modifier || 'straight').toLowerCase();

      let instruction = 'Continue straight';
      let arrow = 'straight';
      if (type === 'arrive') {
        instruction = 'Arrive at stop';
        arrow = 'arrive';
      } else if (mod.includes('sharp left')) {
        instruction = 'Sharp left';
        arrow = 'left';
      } else if (mod.includes('slight left')) {
        instruction = 'Keep left';
        arrow = 'slight-left';
      } else if (mod.includes('left')) {
        instruction = 'Turn left';
        arrow = 'left';
      } else if (mod.includes('sharp right')) {
        instruction = 'Sharp right';
        arrow = 'right';
      } else if (mod.includes('slight right')) {
        instruction = 'Keep right';
        arrow = 'slight-right';
      } else if (mod.includes('right')) {
        instruction = 'Turn right';
        arrow = 'right';
      } else if (mod.includes('uturn')) {
        instruction = 'Make U-turn';
        arrow = 'uturn';
      }
      // Hide blue banner when maneuver is just "Continue straight" on the current road
      if (arrow === 'straight') {
        if (this.turnCue) {
          this.turnCue = null;
          this.hooks.onUpdateHud(this.getHudState());
        }
        return;
      }

      if (step.name && type !== 'arrive') {
        instruction += ` · ${step.name}`;
      }

      this.turnCue = {
        stopKey: reqKey,
        arrow,
        instruction,
        distanceMeters: Math.round(step.distance || route.distance || 0),
        etaMinutes: Math.max(1, Math.round((route.duration || 60) / 60)),
      };
      this.hooks.onUpdateHud(this.getHudState());
    } catch {
      clearTimeout(timer);
      if (this.turnCue && this.turnCue.stopKey !== reqKey) {
        this.turnCue = null;
        this.hooks.onUpdateHud(this.getHudState());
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

    return {
      hasGps: Boolean(this.currentPos),
      isPannedAway: Boolean(this.isPannedAway),
      showRecenter: Boolean(this.currentPos && this.isPannedAway),
      turn: this.turnCue,
      mapUnavailable: this.mapUnavailable || !navigator.onLine,
      distanceMeters,
      bearing,
      styleKey: this.styleKey,
    };
  }
}
