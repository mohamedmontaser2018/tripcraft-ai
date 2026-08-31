// Pure assembly logic, kept separate from the orchestrator's control flow
// so it can be unit tested directly with hand-built fixtures.
//
// The model's finalize_itinerary call only gives us place *names* it thinks
// are good ("visit the Colosseum"). This function cross-references those
// names against the real places the agent actually found via
// search_nearby_places earlier in the same run, and attaches verified
// coordinates when it can find a match. This is what stops the agent from
// silently hallucinating a place that was never actually looked up: every
// itinerary item is either backed by a real tool result or explicitly
// marked unverified.

function findMatch(placeName, knownPlaces) {
  if (!placeName) return null;
  const lower = placeName.toLowerCase().trim();
  if (knownPlaces.has(lower)) return knownPlaces.get(lower);
  for (const [name, place] of knownPlaces) {
    if (lower.includes(name) || name.includes(lower)) return place;
  }
  return null;
}

/**
 * @param {object} rawItinerary - the arguments the model passed to finalize_itinerary
 * @param {object} context
 * @param {Array}  context.geocodedPlaces - results of every geocode_place call this run
 * @param {Array}  context.searchResults - results of every search_nearby_places call this run
 */
function assembleItinerary(rawItinerary, context) {
  const geocodedPlaces = context.geocodedPlaces || [];
  const searchResults = context.searchResults || [];

  const knownPlaces = new Map();
  for (const sr of searchResults) {
    for (const p of sr.places || []) {
      knownPlaces.set(p.name.toLowerCase().trim(), p);
    }
  }

  const days = (rawItinerary.days || [])
    .map((day) => ({
      day: day.day,
      theme: day.theme || null,
      items: (day.items || []).map((item) => {
        const match = findMatch(item.place, knownPlaces);
        return {
          time_of_day: item.time_of_day,
          place: item.place,
          activity: item.activity,
          coordinates: match ? { lat: match.lat, lon: match.lon } : null,
          verified: Boolean(match),
        };
      }),
    }))
    .sort((a, b) => (a.day || 0) - (b.day || 0));

  const totalItems = days.reduce((sum, d) => sum + d.items.length, 0);
  const verifiedItems = days.reduce(
    (sum, d) => sum + d.items.filter((i) => i.verified).length,
    0
  );

  return {
    destination: rawItinerary.destination,
    summary: rawItinerary.summary || null,
    days,
    meta: {
      geocoded_destination: geocodedPlaces[0] || null,
      categories_searched: [...new Set(searchResults.map((sr) => sr.category))],
      total_places_found: knownPlaces.size,
      total_itinerary_items: totalItems,
      verified_itinerary_items: verifiedItems,
    },
  };
}

module.exports = { assembleItinerary };
