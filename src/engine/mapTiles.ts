const TILE_SIZE = 256;
const MIN_LAT = -85.05112878;
const MAX_LAT = 85.05112878;

export interface WorldPixel {
  x: number;
  y: number;
}

export interface SatelliteTileDraw {
  key: string;
  z: number;
  x: number;
  y: number;
  dx: number;
  dy: number;
  drawSize: number;
}

export interface SatelliteViewport {
  tileZoom: number;
  toPx: (lat: number, lon: number) => { px: number; py: number };
  tiles: SatelliteTileDraw[];
}

export function latLonToWorldPx(lat: number, lon: number, zoom: number): WorldPixel {
  const clampedLat = Math.max(MIN_LAT, Math.min(MAX_LAT, lat));
  const sinLat = Math.sin((clampedLat * Math.PI) / 180);
  const scale = TILE_SIZE * 2 ** zoom;
  const x = ((lon + 180) / 360) * scale;
  const y = (0.5 - Math.log((1 + sinLat) / (1 - sinLat)) / (4 * Math.PI)) * scale;
  return { x, y };
}

export function computeSatelliteViewport(
  boundsCoords: Array<{ lat: number; lon: number }>,
  width: number,
  height: number,
  paddingPx = 32,
): SatelliteViewport | null {
  if (boundsCoords.length === 0 || width <= 0 || height <= 0) return null;

  const refZoom = 18;
  let minWx = Infinity;
  let maxWx = -Infinity;
  let minWy = Infinity;
  let maxWy = -Infinity;

  for (const pt of boundsCoords) {
    const wp = latLonToWorldPx(pt.lat, pt.lon, refZoom);
    if (wp.x < minWx) minWx = wp.x;
    if (wp.x > maxWx) maxWx = wp.x;
    if (wp.y < minWy) minWy = wp.y;
    if (wp.y > maxWy) maxWy = wp.y;
  }

  // Ensure single-point bounds still pick a crisp local zoom (~17)
  const spanX = Math.max(240, maxWx - minWx);
  const spanY = Math.max(240, maxWy - minWy);

  const availW = Math.max(40, width - paddingPx * 2);
  const availH = Math.max(40, height - paddingPx * 2);
  const fitRatio = Math.min(availW / spanX, availH / spanY);
  const idealZoom = Math.max(11, Math.min(18.6, refZoom + Math.log2(fitRatio)));

  const tileZoom = Math.max(11, Math.min(18, Math.floor(idealZoom)));
  const zoomScale = 2 ** (tileZoom - refZoom);
  const centerWx = ((minWx + maxWx) / 2) * zoomScale;
  const centerWy = ((minWy + maxWy) / 2) * zoomScale;
  const drawScale = 2 ** (idealZoom - tileZoom);

  const toPx = (lat: number, lon: number) => {
    const wp = latLonToWorldPx(lat, lon, tileZoom);
    return {
      px: width / 2 + (wp.x - centerWx) * drawScale,
      py: height / 2 + (wp.y - centerWy) * drawScale,
    };
  };

  // Determine visible tile indices in tileZoom space
  const halfSpanX = width / (2 * drawScale);
  const halfSpanY = height / (2 * drawScale);
  const worldTiles = 2 ** tileZoom;

  const minTileX = Math.floor((centerWx - halfSpanX) / TILE_SIZE);
  const maxTileX = Math.floor((centerWx + halfSpanX) / TILE_SIZE);
  const minTileY = Math.max(0, Math.floor((centerWy - halfSpanY) / TILE_SIZE));
  const maxTileY = Math.min(worldTiles - 1, Math.floor((centerWy + halfSpanY) / TILE_SIZE));

  const drawSize = TILE_SIZE * drawScale;
  const tiles: SatelliteTileDraw[] = [];

  for (let ty = minTileY; ty <= maxTileY; ty++) {
    for (let tx = minTileX; tx <= maxTileX; tx++) {
      const wrappedX = ((tx % worldTiles) + worldTiles) % worldTiles;
      const tileOriginWx = tx * TILE_SIZE;
      const tileOriginWy = ty * TILE_SIZE;
      tiles.push({
        key: `${tileZoom}/${wrappedX}/${ty}`,
        z: tileZoom,
        x: wrappedX,
        y: ty,
        dx: width / 2 + (tileOriginWx - centerWx) * drawScale,
        dy: height / 2 + (tileOriginWy - centerWy) * drawScale,
        drawSize,
      });
    }
  }

  return {
    tileZoom,
    toPx,
    tiles,
  };
}

interface TileCacheEntry {
  status: 'loading' | 'loaded' | 'error';
  img: HTMLImageElement;
}

const tileCache = new Map<string, TileCacheEntry>();

export function buildEsriSatelliteUrl(z: number, x: number, y: number): string {
  return `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`;
}

export function getSatelliteTileImage(
  z: number,
  x: number,
  y: number,
  onLoaded: () => void,
): HTMLImageElement | null {
  if (typeof Image === 'undefined') return null;

  const key = `${z}/${x}/${y}`;
  const existing = tileCache.get(key);
  if (existing) {
    if (existing.status === 'loaded' && existing.img.naturalWidth > 0) {
      return existing.img;
    }
    return null;
  }

  const img = new Image();
  img.crossOrigin = 'anonymous';
  const entry: TileCacheEntry = { status: 'loading', img };
  tileCache.set(key, entry);

  // Evict oldest entries if cache grows large during extended multi-city browsing
  if (tileCache.size > 320) {
    const firstKey = tileCache.keys().next().value;
    if (firstKey) tileCache.delete(firstKey);
  }

  img.onload = () => {
    entry.status = 'loaded';
    onLoaded();
  };
  img.onerror = () => {
    entry.status = 'error';
  };
  img.src = buildEsriSatelliteUrl(z, x, y);

  return null;
}
