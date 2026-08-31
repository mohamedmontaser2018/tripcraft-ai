// Real tool implementations the agent can call. Both hit free, keyless
// OpenStreetMap infrastructure:
//   - Nominatim for geocoding a place name to coordinates
//   - Overpass for finding real points of interest near coordinates
//
// Both APIs ask (via their usage policy) for a descriptive User-Agent/
// contact string and a reasonable request rate, which we honor below.

const NOMINATIM_URL = "https://nominatim.openstreetmap.org/search";

// The main public Overpass instance (overpass-api.de) is a shared, free
// resource that regularly gets overloaded and returns 502/503/504 under
// load. Falling back to the other well-known public mirrors when that
// happens is the standard resilience pattern for Overpass consumers -
// without it, a single tool call routinely fails not because of a bug but
// because one specific free server is busy.
const OVERPASS_URLS = [
  "https://overpass-api.de/api/interpreter",
  "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
];

function userAgent() {
  const contact = process.env.OSM_CONTACT || "tripcraft-ai-portfolio-project (no contact set)";
  return `TripCraftAI/1.0 (${contact})`;
}

// Maps the small set of categories the agent is allowed to ask for onto
// concrete OpenStreetMap tag filters. Keeping this an explicit allow-list
// (rather than letting the model send arbitrary OSM tags) keeps the
// Overpass queries small, fast, and predictable.
const CATEGORY_FILTERS = {
  historic: ['["historic"]'],
  museum: ['["tourism"="museum"]'],
  attraction: ['["tourism"="attraction"]'],
  restaurant: ['["amenity"="restaurant"]'],
  cafe: ['["amenity"="cafe"]'],
  park: ['["leisure"="park"]'],
  viewpoint: ['["tourism"="viewpoint"]'],
  shopping: ['["shop"="mall"]', '["shop"="department_store"]'],
};

const VALID_CATEGORIES = Object.keys(CATEGORY_FILTERS);

class ToolError extends Error {
  constructor(message) {
    super(message);
    this.name = "ToolError";
  }
}

/**
 * Resolve a free-text place name (e.g. "Rome, Italy") to coordinates via
 * Nominatim's search endpoint.
 */
async function geocodePlace({ place_name }) {
  if (!place_name || typeof place_name !== "string") {
    throw new ToolError("geocode_place requires a non-empty place_name string");
  }
  const url = new URL(NOMINATIM_URL);
  url.searchParams.set("q", place_name);
  url.searchParams.set("format", "jsonv2");
  url.searchParams.set("limit", "1");

  const res = await fetch(url, { headers: { "User-Agent": userAgent(), Accept: "application/json" } });
  if (!res.ok) {
    throw new ToolError(`Nominatim request failed with status ${res.status}`);
  }
  const data = await res.json();
  if (!Array.isArray(data) || data.length === 0) {
    throw new ToolError(`No geocoding result found for "${place_name}"`);
  }
  const top = data[0];
  return {
    place_name,
    lat: parseFloat(top.lat),
    lon: parseFloat(top.lon),
    display_name: top.display_name,
    osm_type: top.osm_type,
  };
}

/**
 * Search for real points of interest near a coordinate using the Overpass
 * API, filtered to one of the supported categories.
 */
async function searchNearbyPlaces({ lat, lon, category, radius_meters = 1500, limit = 8 }) {
  if (typeof lat !== "number" || typeof lon !== "number") {
    throw new ToolError("search_nearby_places requires numeric lat and lon");
  }
  if (!VALID_CATEGORIES.includes(category)) {
    throw new ToolError(
      `Unsupported category "${category}". Valid categories: ${VALID_CATEGORIES.join(", ")}`
    );
  }
  const radius = Math.min(Math.max(radius_meters || 1500, 100), 5000);
  const filters = CATEGORY_FILTERS[category];
  // Nodes only (not ways/relations): the vast majority of named POIs in
  // OSM are mapped as nodes, and an `around` search over ways is
  // considerably more expensive to compute - on the free, shared, often-
  // overloaded public Overpass instances that extra cost is frequently the
  // difference between a query completing and it timing out.
  const clauses = filters.map((f) => `node${f}(around:${radius},${lat},${lon});`).join("\n  ");

  const overpassQueryTimeoutSec = 12;
  const query = `
    [out:json][timeout:${overpassQueryTimeoutSec}];
    (
      ${clauses}
    );
    out center ${Math.min(limit * 3, 50)};
  `;

  // The free Overpass instances occasionally return a transient
  // 429/502/503/504 under load, or - worse - just hang instead of
  // responding. Try each known public mirror in turn (fast fallback, no
  // backoff needed - a different server is a different resource, not the
  // same overloaded one), bounding each attempt with a client-side timeout
  // so one unresponsive mirror can't stall the whole call.
  let lastError;
  for (const baseUrl of OVERPASS_URLS) {
    let res;
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), (overpassQueryTimeoutSec + 5) * 1000);
    try {
      res = await fetch(baseUrl, {
        method: "POST",
        headers: {
          "User-Agent": userAgent(),
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: "data=" + encodeURIComponent(query),
        signal: controller.signal,
      });
    } catch (err) {
      lastError = new ToolError(`Overpass request to ${baseUrl} failed: ${err.message}`);
      continue;
    } finally {
      clearTimeout(timeoutId);
    }
    if (res.ok) {
      return finishSearch(await res.json(), category, radius, limit);
    }
    lastError = new ToolError(`Overpass request to ${baseUrl} failed with status ${res.status}`);
    if ([429, 500, 502, 503, 504].includes(res.status)) {
      continue; // try the next mirror
    }
    throw lastError; // a non-transient error (e.g. 400 bad query) - don't bother with other mirrors
  }
  throw lastError;
}

function finishSearch(data, category, radius, limit) {
  const elements = Array.isArray(data.elements) ? data.elements : [];

  const places = elements
    .map((el) => {
      const tags = el.tags || {};
      const elLat = el.lat ?? el.center?.lat;
      const elLon = el.lon ?? el.center?.lon;
      if (!tags.name || elLat == null || elLon == null) return null;
      return {
        name: tags.name,
        lat: elLat,
        lon: elLon,
        category,
      };
    })
    .filter(Boolean)
    .slice(0, limit);

  return { category, radius_meters: radius, count: places.length, places };
}

module.exports = {
  geocodePlace,
  searchNearbyPlaces,
  ToolError,
  VALID_CATEGORIES,
};
