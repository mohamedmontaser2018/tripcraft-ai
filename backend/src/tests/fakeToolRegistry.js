// A deterministic, network-free stand-in for toolRegistry.js used by the
// orchestration and route tests. It mirrors the shape of the real registry
// (definition + execute + terminal) but never touches Nominatim/Overpass.

function buildFakeToolRegistry({ failGeocode = false, failSearch = false } = {}) {
  return {
    geocode_place: {
      terminal: false,
      definition: { type: "function", function: { name: "geocode_place", parameters: {} } },
      execute: async (args) => {
        if (failGeocode) throw new Error("simulated geocoding failure");
        return {
          place_name: args.place_name,
          lat: 41.9028,
          lon: 12.4964,
          display_name: `${args.place_name} (fake geocode)`,
        };
      },
    },
    search_nearby_places: {
      terminal: false,
      definition: { type: "function", function: { name: "search_nearby_places", parameters: {} } },
      execute: async (args) => {
        if (failSearch) throw new Error("simulated Overpass failure");
        return {
          category: args.category,
          radius_meters: args.radius_meters || 1500,
          count: 2,
          places: [
            { name: `Fake ${args.category} Spot A`, lat: 41.89, lon: 12.49, category: args.category },
            { name: `Fake ${args.category} Spot B`, lat: 41.891, lon: 12.492, category: args.category },
          ],
        };
      },
    },
    finalize_itinerary: {
      terminal: true,
      definition: { type: "function", function: { name: "finalize_itinerary", parameters: {} } },
      execute: async (args) => args,
    },
  };
}

function toolCallMessage(calls) {
  return {
    role: "assistant",
    tool_calls: calls.map((c, i) => ({
      id: `call_${i}_${c.name}`,
      function: { name: c.name, arguments: JSON.stringify(c.args || {}) },
    })),
  };
}

module.exports = { buildFakeToolRegistry, toolCallMessage };
