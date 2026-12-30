// Live MapLibre GL JS + OpenFreeMap Navigate View
// - Crisp blue directional GPS arrow with low-pass/dead-zone heading filter
// - Permanent native GeoJSON circle + symbol layers for all route stops
// - Conditional ▲ Re-centre pill (only shown when panned/zoomed away from live GPS)
// - Smart OSRM route caching keyed by today's date + stop coordinates signature
// - Hysteresis proximity auto-advance (~38m) with smooth horizontal card slide

const MAP_STYLES = {
  dark: 'https://tiles.openfreemap.org/styles/fiord',
  liberty: 'https://tiles.openfreemap.org/styles/liberty',
};

const OSRM_CACHE_KEY = 'tb_osrm_route_cache_v1';
const EMPTY_FC = { type: 'FeatureCollection', features: [] };

let maplibreglPromise = null;
function loadMapLibre() {
  if (!maplibreglPromise) {
    maplibreglPromise = import('https://unpkg.com/maplibre-gl@^6.3.0/dist/maplibre-gl.mjs').catch(() => null);
  }
  return maplibreglPromise;
}

function getTodayIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function normalizeAngleDelta(fromDeg, toDeg) {
  let d = ((toDeg - fromDeg + 540) % 360) - 180;
  if (d < -180) d += 360;
  return d;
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

function computeRouteSignature(groups) {
  let hash = 2166136261;
  for (let i = 0; i < groups.length; i++) {
    const g = groups[i];
    const s = `${g.key}:${g.lat != null ? Number(g.lat).toFixed(5) : ''},${g.lng != null ? Number(g.lng).toFixed(5) : ''}|`;
    for (let j = 0; j < s.length; j++) {
      hash ^= s.charCodeAt(j);
      hash = Math.imul(hash, 16777619);
    }
  }
  return `${groups.length}_${(hash >>> 0).toString(36)}`;
}

function loadOsrmCache(expectedDate, expectedSig) {
  try {
    const raw = localStorage.getItem(OSRM_CACHE_KEY);
    if (!raw) return { date: expectedDate, sig: expectedSig, legs: {} };
    const parsed = JSON.parse(raw);
    if (parsed && parsed.date === expectedDate && parsed.sig === expectedSig && parsed.legs) {
      return parsed;
    }
  } catch {}
  return { date: expectedDate, sig: expectedSig, legs: {} };
}

function saveOsrmCache(cacheObj) {
  try {
    // Keep cache compact (cap at 120 legs)
    const keys = Object.keys(cacheObj.legs || {});
    if (keys.length > 120) {
      keys.slice(0, keys.length - 120).forEach((k) => delete cacheObj.legs[k]);
    }
    localStorage.setItem(OSRM_CACHE_KEY, JSON.stringify(cacheObj));
  } catch {}
}

function minDistanceToLineMeters(lat, lng, coords) {
  if (!Array.isArray(coords) || !coords.length) return Infinity;
  let best = Infinity;
  for (let i = 0; i < coords.length; i++) {
    const pt = coords[i];
    const d = haversineMeters(lat, lng, pt[1], pt[0]);
    if (d < best) best = d;
  }
  return best;
}

function createDirectionalArrowElement() {
  const wrap = document.createElement('div');
  wrap.className = 'user-gps-arrow';
  wrap.innerHTML = `
    <span class="user-gps-pulse"></span>
    <svg class="user-gps-arrow-svg" width="32" height="32" viewBox="0 0 32 32" fill="none" aria-hidden="true">
      <path d="M16 3L27.5 26.5L16 21.2L4.5 26.5L16 3Z" fill="#2563EB" stroke="#FFFFFF" stroke-width="3" stroke-linejoin="round"/>
    </svg>
  `;
  return wrap;
}

export class NavigateController {
  constructor(hooks) {
    // hooks: { getGroups, getClientStatus, hasMagToday, getSettings, onSelectIndex, onAutoAdvance, onSpeak, onUpdateHud, onMapInteracting }
    this.hooks = hooks;
    this.map = null;
    this.containerEl = null;
    this.maplibregl = null;
    this.userMarker = null;
    this.watchId = null;
    this.currentPos = null; // { lat, lng, heading, isMoving }
    this.smoothedHeading = null;
    this.styleKey = localStorage.getItem('tb_map_style') || 'dark';
    this.mapUnavailable = false;
    this.activeIndex = 0;
    this.lastAutoSpokenKey = null;
    this.manualOverrideUntil = 0;
    this.isPannedAway = false;
    this.isUserTouchingMap = false;
    this.activeTouchCount = 0;
    this.restoreCardTimer = null;
    this._onTouchStart = null;
    this._onTouchEnd = null;
    this.turnCue = null;
    this.lastRouteFetch = { key: null, ts: 0, lat: null, lng: null };
    this.routeAbort = null;
    this.lastCameraUpdateTs = 0;
    this.lastHudEmitTs = 0;
    this.proximityCandidate = null; // { idx, sinceTs }
    this.lastAutoAdvanceTs = 0;
    this._mapClickBound = false;
  }

  async mount(containerEl, activeIndex = 0) {
    this.containerEl = containerEl;
    this.activeIndex = activeIndex;
    this.isPannedAway = false;
    this.isUserTouchingMap = false;
    this.activeTouchCount = 0;
    this.proximityCandidate = null;
    this._mapClickBound = false;
    this.startGps();

    const ml = await loadMapLibre();
    if (!ml) {
      this.mapUnavailable = true;
      this.emitHud(true);
      return;
    }
    this.maplibregl = ml;
    this.mapUnavailable = false;

    const groups = this.hooks.getGroups();
    const clampedIdx = Math.max(0, Math.min(groups.length - 1, activeIndex));
    const initialGroup = groups[clampedIdx] || groups.find((g) => isValidCoord(g.lat, g.lng));
    const defaultCenter = (window.APP_CONFIG && window.APP_CONFIG.DEFAULT_CENTER) || [6.0241, 47.2378];
    const center =
      initialGroup && isValidCoord(initialGroup.lat, initialGroup.lng)
        ? [Number(initialGroup.lng), Number(initialGroup.lat)]
        : defaultCenter;

    if (this.map) {
      this.map.remove();
      this.map = null;
    }

    try {
      this.map = new ml.Map({
        container: containerEl,
        style: MAP_STYLES[this.styleKey] || MAP_STYLES.dark,
        center,
        zoom: (window.APP_CONFIG && window.APP_CONFIG.DEFAULT_ZOOM) || 15.5,
        attributionControl: false,
      });

      this.bindInteractionAutoHide(containerEl);

      this.map.on('error', () => {
        if (!navigator.onLine) {
          this.mapUnavailable = true;
          this.emitHud(true);
        }
      });

      this.map.on('dragstart', () => {
        this.isUserTouchingMap = true;
        this.setPannedAway(true);
        this.hideCardForMapInteraction();
      });

      this.map.on('zoomstart', () => {
        if (this.activeTouchCount > 0) {
          this.isUserTouchingMap = true;
          this.setPannedAway(true);
        }
        this.hideCardForMapInteraction();
      });

      this.map.on('moveend', () => {
        this.isUserTouchingMap = this.activeTouchCount > 0;
        this.updatePannedAwayState();
        this.scheduleCardRestore();
      });

      this.map.on('styledata', () => {
        this.ensureRouteLayers();
        this.updateRoutePolylines();
        this.renderPins();
      });

      this.map.on('load', () => {
        this.ensureRouteLayers();
        this.bindStopLayerClicks();
        this.renderPins();
        this.focusBuilding(this.activeIndex, false);
      });
    } catch {
      this.mapUnavailable = true;
      this.emitHud(true);
    }
  }

  bindStopLayerClicks() {
    if (!this.map || this._mapClickBound) return;
    this._mapClickBound = true;
    this.map.on('click', (e) => {
      if (!this.map || !this.map.getLayer('route-stops-circles')) return;
      const pad = 14;
      const bbox = [
        [e.point.x - pad, e.point.y - pad],
        [e.point.x + pad, e.point.y + pad],
      ];
      const features = this.map.queryRenderedFeatures(bbox, { layers: ['route-stops-circles'] });
      if (features && features.length) {
        const idx = Number(features[0].properties && features[0].properties.idx);
        if (Number.isFinite(idx)) this.manualSelect(idx);
      }
    });
  }

  bindInteractionAutoHide(containerEl) {
    this.unbindInteractionAutoHide();
    this._onTouchStart = (ev) => {
      this.activeTouchCount = ev.touches ? ev.touches.length : 1;
      this.isUserTouchingMap = true;
      this.hideCardForMapInteraction();
    };
    this._onTouchEnd = (ev) => {
      this.activeTouchCount = ev.touches ? ev.touches.length : 0;
      if (this.activeTouchCount === 0) {
        this.isUserTouchingMap = false;
        this.scheduleCardRestore();
      }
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
    if (this.userMarker) {
      this.userMarker.remove();
      this.userMarker = null;
    }
    if (this.map) {
      this.map.remove();
      this.map = null;
    }
    this.containerEl = null;
    this._mapClickBound = false;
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
        this.renderPins();
      });
    }
    return this.styleKey;
  }

  detectStyleFont() {
    try {
      const style = this.map && this.map.getStyle();
      const layers = (style && style.layers) || [];
      for (let i = 0; i < layers.length; i++) {
        const tf = layers[i].layout && layers[i].layout['text-font'];
        if (Array.isArray(tf) && tf.length && typeof tf[0] === 'string') return tf;
      }
    } catch {}
    return ['Noto Sans Bold'];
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

      // Permanent GeoJSON stop dots + numbers (native WebGL layers, zero DOM marker thrash)
      if (!this.map.getSource('route-stops')) {
        this.map.addSource('route-stops', { type: 'geojson', data: EMPTY_FC });
        this.map.addLayer({
          id: 'route-stops-circles',
          type: 'circle',
          source: 'route-stops',
          paint: {
            'circle-radius': [
              'match',
              ['get', 'state'],
              'active', 14,
              'upcoming', 10,
              6.5,
            ],
            'circle-color': [
              'match',
              ['get', 'state'],
              'active', '#22D3EE',
              'missed', '#EF4444',
              'done', '#64748B',
              'mag', '#A855F7',
              'upcoming', '#1D4ED8',
              '#3B82F6',
            ],
            'circle-stroke-color': '#FFFFFF',
            'circle-stroke-width': [
              'match',
              ['get', 'state'],
              'active', 2.8,
              2,
            ],
            'circle-opacity': [
              'match',
              ['get', 'state'],
              'done', 0.65,
              1,
            ],
          },
        });

        this.map.addLayer({
          id: 'route-stops-labels',
          type: 'symbol',
          source: 'route-stops',
          layout: {
            'text-field': ['get', 'label'],
            'text-font': this.detectStyleFont(),
            'text-size': [
              'match',
              ['get', 'state'],
              'active', 12,
              'upcoming', 10,
              9,
            ],
            'text-allow-overlap': true,
            'text-ignore-placement': true,
          },
          paint: {
            'text-color': [
              'match',
              ['get', 'state'],
              'active', '#18191A',
              '#FFFFFF',
            ],
            'text-opacity': [
              'case',
              ['==', ['get', 'showNum'], 1],
              1,
              ['step', ['zoom'], 0, 15.5, 0.92],
            ],
          },
        });
      }
    } catch {
      // Style still initializing; retried on styledata/load
    }
  }

  updateRoutePolylines() {
    if (!this.map) return;
    this.ensureRouteLayers();
    if (!this.map.getSource('route-remaining')) return;

    const groups = this.hooks.getGroups();
    const clampedIdx = Math.min(this.activeIndex, groups.length - 1);
    const passedCoords = [];
    const remainingCoords = [];

    groups.forEach((g, idx) => {
      if (!isValidCoord(g.lat, g.lng)) return;
      const pt = [Number(g.lng), Number(g.lat)];
      if (idx <= clampedIdx) passedCoords.push(pt);
      if (idx >= clampedIdx) remainingCoords.push(pt);
    });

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

  renderPins() {
    if (!this.map) return;
    this.ensureRouteLayers();
    const src = this.map.getSource('route-stops');
    if (!src) return;

    const groups = this.hooks.getGroups();
    const features = [];

    // Push non-active stops first so the active stop renders on top
    let activeFeature = null;
    groups.forEach((g, idx) => {
      if (!isValidCoord(g.lat, g.lng)) return;
      const anyMissed = g.clients.some((c) => this.hooks.getClientStatus(c.id) === 'missed');
      const allDone = g.clients.every((c) => this.hooks.getClientStatus(c.id) === 'delivered');
      const anyMag = g.clients.some((c) => this.hooks.hasMagToday(c));
      const isActive = idx === this.activeIndex;
      const isUpcoming = idx === this.activeIndex + 1 || idx === this.activeIndex + 2;

      let stopState = 'normal';
      if (isActive) stopState = 'active';
      else if (anyMissed) stopState = 'missed';
      else if (allDone || idx < this.activeIndex) stopState = 'done';
      else if (anyMag) stopState = 'mag';
      else if (isUpcoming) stopState = 'upcoming';

      const feat = {
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [Number(g.lng), Number(g.lat)] },
        properties: {
          idx,
          label: String(idx + 1),
          state: stopState,
          showNum: isActive || isUpcoming ? 1 : 0,
        },
      };
      if (isActive) activeFeature = feat;
      else features.push(feat);
    });
    if (activeFeature) features.push(activeFeature);

    src.setData({ type: 'FeatureCollection', features });
    this.updateRoutePolylines();
  }

  manualSelect(idx) {
    this.manualOverrideUntil = Date.now() + 25000;
    this.proximityCandidate = null;
    this.focusBuilding(idx, true);
    this.hooks.onSelectIndex(idx);
  }

  focusBuilding(idx, animate = true) {
    const groups = this.hooks.getGroups();
    if (!groups.length) return;
    // Allow idx === groups.length for the final "Finish Route" card
    this.activeIndex = Math.max(0, Math.min(groups.length, idx));
    const g = groups[Math.min(this.activeIndex, groups.length - 1)];
    this.renderPins();

    if (this.map && g && isValidCoord(g.lat, g.lng) && !this.isUserTouchingMap) {
      const settings = this.hooks.getSettings();
      const bearing =
        settings.mapTurnsWithMe && this.smoothedHeading != null ? this.smoothedHeading : 0;
      const opts = {
        center: [Number(g.lng), Number(g.lat)],
        zoom: Math.max(this.map.getZoom(), 16.5),
        bearing,
      };
      if (animate) this.map.easeTo({ ...opts, duration: 360 });
      else this.map.jumpTo(opts);
    }
    this.updatePannedAwayState();
    this.maybeFetchTurnByTurn();
    this.emitHud(true);
  }

  setPannedAway(val) {
    const next = Boolean(val);
    if (next !== this.isPannedAway) {
      this.isPannedAway = next;
      this.emitHud(true);
    }
  }

  updatePannedAwayState() {
    if (!this.map || !this.currentPos) {
      this.setPannedAway(false);
      return;
    }
    const c = this.map.getCenter();
    const dist = haversineMeters(c.lat, c.lng, this.currentPos.lat, this.currentPos.lng);
    this.setPannedAway(dist > 35);
  }

  recenter() {
    if (this.map && this.currentPos) {
      this.isPannedAway = false;
      this.isUserTouchingMap = false;
      const settings = this.hooks.getSettings();
      const bearing =
        settings.mapTurnsWithMe && this.smoothedHeading != null ? this.smoothedHeading : 0;
      this.map.easeTo({
        center: [this.currentPos.lng, this.currentPos.lat],
        zoom: 17,
        bearing,
        duration: 380,
      });
      this.lastCameraUpdateTs = Date.now();
      this.emitHud(true);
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
        const isMoving = (Number.isFinite(speed) && speed >= 0.45) || movedFromPrev >= 2.8;

        // Low-pass + dead-zone heading filter (prevents jitter & stationary flips)
        let candidateHeading = null;
        if (isMoving) {
          if (Number.isFinite(heading) && heading >= 0) {
            candidateHeading = heading % 360;
          } else if (prevPos && movedFromPrev >= 3.0) {
            candidateHeading = bearingDegrees(prevPos.lat, prevPos.lng, lat, lng);
          }
        }

        if (candidateHeading !== null) {
          if (this.smoothedHeading === null) {
            this.smoothedHeading = candidateHeading;
          } else {
            const delta = normalizeAngleDelta(this.smoothedHeading, candidateHeading);
            if (Math.abs(delta) >= 4) {
              this.smoothedHeading = (this.smoothedHeading + delta * 0.35 + 360) % 360;
            }
          }
        }

        this.currentPos = {
          lat,
          lng,
          heading: this.smoothedHeading,
          isMoving,
        };

        if (this.map && this.maplibregl) {
          if (!this.userMarker) {
            const el = createDirectionalArrowElement();
            this.userMarker = new this.maplibregl.Marker({
              element: el,
              anchor: 'center',
              rotationAlignment: 'map',
            })
              .setLngLat([lng, lat])
              .addTo(this.map);
          } else {
            this.userMarker.setLngLat([lng, lat]);
          }
          if (this.smoothedHeading !== null) {
            this.userMarker.setRotation(this.smoothedHeading);
          }

          // Smooth throttled camera tracking — never fights user gestures
          const now = Date.now();
          if (!this.isUserTouchingMap && !this.isPannedAway && now - this.lastCameraUpdateTs >= 650) {
            const settings = this.hooks.getSettings();
            const targetBearing =
              settings.mapTurnsWithMe && this.smoothedHeading !== null
                ? this.smoothedHeading
                : this.map.getBearing();
            const bearingDiff = Math.abs(normalizeAngleDelta(this.map.getBearing(), targetBearing));
            const center = this.map.getCenter();
            const centerDrift = haversineMeters(center.lat, center.lng, lat, lng);
            if (centerDrift >= 6 || (settings.mapTurnsWithMe && bearingDiff >= 5)) {
              this.lastCameraUpdateTs = now;
              this.map.easeTo({
                center: [lng, lat],
                bearing: targetBearing,
                duration: 450,
                essential: true,
              });
            }
          }
          this.updateRoutePolylines();
          this.updatePannedAwayState();
        }

        this.checkAutoAdvance();
        this.maybeFetchTurnByTurn();
        this.emitHud(false);
      },
      () => {
        this.currentPos = null;
        this.turnCue = null;
        this.isPannedAway = false;
        this.emitHud(true);
      },
      { enableHighAccuracy: true, maximumAge: 2500, timeout: 15000 }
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
    const now = Date.now();
    if (!settings.autoAdvance || !this.currentPos || now < this.manualOverrideUntil) return;

    const radiusM = Number(settings.autoAdvanceRadiusM) > 0 ? Number(settings.autoAdvanceRadiusM) : 38;
    const groups = this.hooks.getGroups();
    if (!groups.length || this.activeIndex >= groups.length) return;

    const activeGroup = groups[this.activeIndex];
    const distToActive =
      activeGroup && isValidCoord(activeGroup.lat, activeGroup.lng)
        ? haversineMeters(this.currentPos.lat, this.currentPos.lng, Number(activeGroup.lat), Number(activeGroup.lng))
        : Infinity;

    // Spoken arrival for the current stop when arriving within radius
    if (settings.spokenArrivals && activeGroup && distToActive <= radiusM && this.lastAutoSpokenKey !== activeGroup.key) {
      this.lastAutoSpokenKey = activeGroup.key;
      this.hooks.onSpeak(activeGroup);
    }

    // Look for nearest upcoming stop within radiusM with hysteresis + dwell guard
    if (now - this.lastAutoAdvanceTs < 4500) return;

    let nearestIdx = -1;
    let nearestDist = Infinity;
    for (let idx = this.activeIndex + 1; idx < groups.length; idx++) {
      const g = groups[idx];
      if (!isValidCoord(g.lat, g.lng)) continue;
      const d = haversineMeters(this.currentPos.lat, this.currentPos.lng, Number(g.lat), Number(g.lng));
      if (d < nearestDist) {
        nearestDist = d;
        nearestIdx = idx;
      }
    }

    // Must be within radiusM AND meaningfully closer than current stop (prevents flip-flopping on same street)
    const passesHysteresis =
      nearestIdx !== -1 && nearestDist <= radiusM && nearestDist + 8 < distToActive;

    if (!passesHysteresis) {
      this.proximityCandidate = null;
      return;
    }

    if (!this.proximityCandidate || this.proximityCandidate.idx !== nearestIdx) {
      this.proximityCandidate = { idx: nearestIdx, sinceTs: now };
      return;
    }

    const dwellMs = now - this.proximityCandidate.sinceTs;
    if (dwellMs >= 1600 || nearestDist <= 18) {
      this.proximityCandidate = null;
      this.lastAutoAdvanceTs = now;
      const target = groups[nearestIdx];
      if (this.hooks.onAutoAdvance) {
        this.hooks.onAutoAdvance(nearestIdx);
      } else {
        this.focusBuilding(nearestIdx, true);
        this.hooks.onSelectIndex(nearestIdx);
      }
      if (settings.spokenArrivals && target && this.lastAutoSpokenKey !== target.key) {
        this.lastAutoSpokenKey = target.key;
        this.hooks.onSpeak(target);
      }
    }
  }

  async maybeFetchTurnByTurn() {
    const groups = this.hooks.getGroups();
    const active = groups[this.activeIndex] || null;

    if (
      !this.currentPos ||
      !this.currentPos.isMoving ||
      !active ||
      !isValidCoord(active.lat, active.lng)
    ) {
      if (this.turnCue) {
        this.turnCue = null;
        this.emitHud(true);
      }
      return;
    }

    const reqKey = active.key;
    if (this.turnCue && this.turnCue.stopKey !== reqKey) {
      this.turnCue = null;
      this.emitHud(true);
    }

    // 1. Check smart OSRM cache (date + ordered stop coords signature + off-route drift check)
    const settings = this.hooks.getSettings();
    const offRouteM = Number(settings.offRouteRefetchM) > 0 ? Number(settings.offRouteRefetchM) : 45;
    const isFr = settings.lang === 'fr';
    const today = getTodayIso();
    const sig = computeRouteSignature(groups);
    const cache = loadOsrmCache(today, sig);
    const cachedLeg = cache.legs && cache.legs[reqKey];
    if (cachedLeg && cachedLeg.lang === (isFr ? 'fr' : 'en')) {
      const drift = minDistanceToLineMeters(this.currentPos.lat, this.currentPos.lng, cachedLeg.coords);
      if (drift <= offRouteM) {
        const remainingDist = Math.round(
          haversineMeters(this.currentPos.lat, this.currentPos.lng, Number(active.lat), Number(active.lng))
        );
        if (cachedLeg.cue) {
          this.turnCue = {
            ...cachedLeg.cue,
            stopKey: reqKey,
            distanceMeters: Math.min(cachedLeg.cue.distanceMeters || remainingDist, remainingDist),
          };
        } else {
          this.turnCue = null;
        }
        this.emitHud(false);
        return;
      }
    }

    if (!navigator.onLine) return;

    const now = Date.now();
    const sameStop = this.lastRouteFetch.key === reqKey;
    const moved =
      this.lastRouteFetch.lat != null
        ? haversineMeters(this.currentPos.lat, this.currentPos.lng, this.lastRouteFetch.lat, this.lastRouteFetch.lng)
        : Infinity;

    if (sameStop && now - this.lastRouteFetch.ts < 12000 && moved < 20) return;

    this.lastRouteFetch = { key: reqKey, ts: now, lat: this.currentPos.lat, lng: this.currentPos.lng };
    if (this.routeAbort) {
      try { this.routeAbort.abort(); } catch {}
    }
    const ctrl = new AbortController();
    this.routeAbort = ctrl;
    const timer = setTimeout(() => ctrl.abort(), 4500);

    try {
      const url = `https://router.project-osrm.org/route/v1/foot/${this.currentPos.lng},${this.currentPos.lat};${Number(active.lng)},${Number(active.lat)}?steps=true&overview=simplified&geometries=geojson`;
      const res = await fetch(url, { signal: ctrl.signal });
      clearTimeout(timer);
      if (!res.ok) {
        this.turnCue = null;
        this.emitHud(true);
        return;
      }
      const data = await res.json();
      const currentGroups = this.hooks.getGroups();
      const currentActive = currentGroups[this.activeIndex];
      if (!currentActive || currentActive.key !== reqKey) return;

      const route = data && data.routes && data.routes[0];
      const leg = route && route.legs && route.legs[0];
      const steps = leg && Array.isArray(leg.steps) ? leg.steps : [];
      const geomCoords = (route && route.geometry && route.geometry.coordinates) || [
        [this.currentPos.lng, this.currentPos.lat],
        [Number(active.lng), Number(active.lat)],
      ];

      if (!steps.length || !Number.isFinite(route.distance)) {
        this.turnCue = null;
        this.emitHud(true);
        return;
      }

      const step =
        steps.length > 1 && steps[0].maneuver && steps[0].maneuver.type === 'depart' && (steps[0].distance || 0) < 10
          ? steps[1]
          : steps[0];
      const m = step.maneuver || {};
      const type = String(m.type || '');
      const mod = String(m.modifier || 'straight').toLowerCase();

      let instruction = isFr ? 'Continuez tout droit' : 'Continue straight';
      let arrow = 'straight';
      if (type === 'arrive') {
        instruction = isFr ? 'Arrivée à l’arrêt' : 'Arrive at stop';
        arrow = 'arrive';
      } else if (mod.includes('sharp left')) {
        instruction = isFr ? 'Tournez fort à gauche' : 'Sharp left';
        arrow = 'left';
      } else if (mod.includes('slight left')) {
        instruction = isFr ? 'Serrez à gauche' : 'Keep left';
        arrow = 'slight-left';
      } else if (mod.includes('left')) {
        instruction = isFr ? 'Tournez à gauche' : 'Turn left';
        arrow = 'left';
      } else if (mod.includes('sharp right')) {
        instruction = isFr ? 'Tournez fort à droite' : 'Sharp right';
        arrow = 'right';
      } else if (mod.includes('slight right')) {
        instruction = isFr ? 'Serrez à droite' : 'Keep right';
        arrow = 'slight-right';
      } else if (mod.includes('right')) {
        instruction = isFr ? 'Tournez à droite' : 'Turn right';
        arrow = 'right';
      } else if (mod.includes('uturn')) {
        instruction = isFr ? 'Faites demi-tour' : 'Make U-turn';
        arrow = 'uturn';
      }

      let cue = null;
      if (arrow !== 'straight') {
        if (step.name && type !== 'arrive') {
          instruction += ` · ${step.name}`;
        }
        cue = {
          stopKey: reqKey,
          arrow,
          instruction,
          distanceMeters: Math.round(step.distance || route.distance || 0),
          etaMinutes: Math.max(1, Math.round((route.duration || 60) / 60)),
        };
      }

      cache.legs[reqKey] = { coords: geomCoords, cue, lang: isFr ? 'fr' : 'en', fetchedAt: Date.now() };
      saveOsrmCache(cache);

      this.turnCue = cue;
      this.emitHud(true);
    } catch {
      clearTimeout(timer);
      if (this.turnCue && this.turnCue.stopKey !== reqKey) {
        this.turnCue = null;
        this.emitHud(true);
      }
    }
  }

  emitHud(force = false) {
    const now = Date.now();
    if (!force && now - this.lastHudEmitTs < 500) return;
    this.lastHudEmitTs = now;
    if (this.hooks.onUpdateHud) this.hooks.onUpdateHud(this.getHudState());
  }

  getHudState() {
    const groups = this.hooks.getGroups();
    const active = groups[this.activeIndex] || null;
    let distanceMeters = null;
    let bearing = 0;

    if (this.currentPos && active && isValidCoord(active.lat, active.lng)) {
      distanceMeters = Math.round(
        haversineMeters(this.currentPos.lat, this.currentPos.lng, Number(active.lat), Number(active.lng))
      );
      bearing = Math.round(
        bearingDegrees(this.currentPos.lat, this.currentPos.lng, Number(active.lat), Number(active.lng))
      );
    }

    return {
      hasGps: Boolean(this.currentPos),
      isPannedAway: Boolean(this.isPannedAway),
      showRecenter: Boolean(this.currentPos && this.isPannedAway),
      turn: this.turnCue,
      mapUnavailable: this.mapUnavailable,
      distanceMeters,
      bearing,
      styleKey: this.styleKey,
    };
  }
}
