// Wires the real tool implementations (tools.js) into a registry the
// orchestrator can drive generically: each entry knows its OpenAI
// function-calling schema, how to execute it, and whether calling it ends
// the run. This is also the seam tests use to inject a fake registry so the
// orchestration tests never hit the network.

const { geocodePlace, searchNearbyPlaces, VALID_CATEGORIES } = require("./tools");

function buildDefaultToolRegistry() {
  return {
    geocode_place: {
      terminal: false,
      definition: {
        type: "function",
        function: {
          name: "geocode_place",
          description: "Resolve a free-text place name (city, landmark, address) to latitude/longitude coordinates.",
          parameters: {
            type: "object",
            properties: {
              place_name: { type: "string", description: 'e.g. "Rome, Italy" or "Colosseum"' },
            },
            required: ["place_name"],
          },
        },
      },
      execute: geocodePlace,
    },
    search_nearby_places: {
      terminal: false,
      definition: {
        type: "function",
        function: {
          name: "search_nearby_places",
          description: "Find real points of interest near a coordinate, filtered by category.",
          parameters: {
            type: "object",
            properties: {
              lat: { type: "number" },
              lon: { type: "number" },
              category: { type: "string", enum: VALID_CATEGORIES },
              radius_meters: { type: "number", description: "Search radius in meters, default 1500, max 5000" },
              limit: { type: "number", description: "Max results to return, default 8" },
            },
            required: ["lat", "lon", "category"],
          },
        },
      },
      execute: searchNearbyPlaces,
    },
    finalize_itinerary: {
      terminal: true,
      definition: {
        type: "function",
        function: {
          name: "finalize_itinerary",
          description:
            "Submit the final day-by-day itinerary once enough places have been found via geocode_place and search_nearby_places. Calling this ends the planning process.",
          parameters: {
            type: "object",
            properties: {
              destination: { type: "string" },
              summary: { type: "string" },
              days: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    day: { type: "integer" },
                    theme: { type: "string" },
                    items: {
                      type: "array",
                      items: {
                        type: "object",
                        properties: {
                          time_of_day: { type: "string", enum: ["morning", "afternoon", "evening"] },
                          place: { type: "string" },
                          activity: { type: "string" },
                        },
                        required: ["time_of_day", "place", "activity"],
                      },
                    },
                  },
                  required: ["day", "items"],
                },
              },
            },
            required: ["destination", "days"],
          },
        },
      },
      // finalize_itinerary is a "virtual" tool: it doesn't call out to
      // anything, it just echoes back the structured itinerary the model
      // built, which the orchestrator treats as the run's final result.
      execute: async (args) => args,
    },
  };
}

module.exports = { buildDefaultToolRegistry };
