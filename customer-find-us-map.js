// The browser key is intentionally public but restricted to approved website origins.
async function initFindUsMap({document, L, fetch, setTimeout, clearTimeout}) {
  const container = document.getElementById('delivery-map');
  const fallback = document.getElementById('delivery-map-fallback');
  if (!container || !fallback || !L) return;
  let map;
  let timer;
  let failed = false;
  const fail = () => {
    if (failed) return;
    failed = true;
    clearTimeout(timer);
    if (map) map.remove();
    container.style.display = 'none';
    container.setAttribute('aria-hidden', 'true');
    fallback.hidden = false;
  };
  try {
    const controller = new AbortController();
    timer = setTimeout(() => controller.abort(), 5000);
    const response = await fetch('/api/map-config', {signal: controller.signal, cache: 'no-store'});
    if (!response.ok) throw new Error('Map configuration unavailable');
    const {key} = await response.json();
    clearTimeout(timer);
    if (typeof key !== 'string' || !key.trim()) return fail();
    const lat = 53.744437;
    const lng = -1.576570;
    container.style.position = '';
    map = L.map(container).setView([lat, lng], 15);
    const tiles = L.tileLayer('https://basemaps.cartocdn.com/rastertiles/light_all/{z}/{x}/{y}.png?key=' + encodeURIComponent(key), {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap contributors &copy; CARTO'
    });
    tiles.on('tileerror', fail);
    tiles.on('load', () => {
      if (failed) return;
      clearTimeout(timer);
      container.style.visibility = '';
      container.style.pointerEvents = '';
      container.removeAttribute('aria-hidden');
      fallback.hidden = true;
      map.invalidateSize();
    });
    const brandIcon = L.divIcon({
      className: 'brand-marker',
      html: '<div class="brand-marker-inner"></div>',
      iconSize: [26, 32],
      iconAnchor: [13, 32],
      popupAnchor: [0, -30]
    });
    L.marker([lat, lng], {icon: brandIcon}).addTo(map)
      .bindPopup("Rung's Thai Kitchen<br>30 Topcliffe Mews<br>Morley, LS27 8UL").openPopup();
    L.circle([lat, lng], {radius: 3 * 1609.34, color: '#b65b00', fillColor: '#ffb347', fillOpacity: 0.18, weight: 2}).addTo(map);
    timer = setTimeout(fail, 12000);
    tiles.addTo(map);
  } catch {
    fail();
  }
}
if (typeof module !== 'undefined') module.exports = {initFindUsMap};
if (typeof window !== 'undefined') document.addEventListener('DOMContentLoaded', () => {
  initFindUsMap({document, L: window.L, fetch: window.fetch.bind(window), setTimeout: window.setTimeout.bind(window), clearTimeout: window.clearTimeout.bind(window)});
});
