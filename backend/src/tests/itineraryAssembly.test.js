const { assembleItinerary } = require("../agent/itineraryAssembly");

describe("assembleItinerary (pure logic, no DB/network)", () => {
  const context = {
    geocodedPlaces: [{ place_name: "Rome, Italy", lat: 41.9, lon: 12.49, display_name: "Rome, Italy" }],
    searchResults: [
      {
        category: "historic",
        places: [
          { name: "Colosseum", lat: 41.8902, lon: 12.4922, category: "historic" },
          { name: "Roman Forum", lat: 41.8925, lon: 12.4853, category: "historic" },
        ],
      },
      {
        category: "restaurant",
        places: [{ name: "Trattoria Da Enzo", lat: 41.888, lon: 12.475, category: "restaurant" }],
      },
    ],
  };

  test("attaches verified coordinates when an item's place matches a found place exactly", () => {
    const raw = {
      destination: "Rome",
      days: [{ day: 1, items: [{ time_of_day: "morning", place: "Colosseum", activity: "Explore the ruins" }] }],
    };
    const result = assembleItinerary(raw, context);
    expect(result.days[0].items[0].verified).toBe(true);
    expect(result.days[0].items[0].coordinates).toEqual({ lat: 41.8902, lon: 12.4922 });
  });

  test("matches case-insensitively and via substring (model paraphrases the name)", () => {
    const raw = {
      destination: "Rome",
      days: [{ day: 1, items: [{ time_of_day: "evening", place: "trattoria da enzo restaurant", activity: "Dinner" }] }],
    };
    const result = assembleItinerary(raw, context);
    expect(result.days[0].items[0].verified).toBe(true);
    expect(result.days[0].items[0].coordinates.lat).toBeCloseTo(41.888);
  });

  test("marks an item unverified (no coordinates) when it wasn't in any search result", () => {
    const raw = {
      destination: "Rome",
      days: [{ day: 1, items: [{ time_of_day: "afternoon", place: "A Place The Model Invented", activity: "Visit" }] }],
    };
    const result = assembleItinerary(raw, context);
    expect(result.days[0].items[0].verified).toBe(false);
    expect(result.days[0].items[0].coordinates).toBeNull();
  });

  test("sorts days by day number and computes meta counts/categories", () => {
    const raw = {
      destination: "Rome",
      summary: "A short history & food trip",
      days: [
        { day: 2, items: [{ time_of_day: "morning", place: "Colosseum", activity: "x" }] },
        {
          day: 1,
          items: [
            { time_of_day: "morning", place: "Roman Forum", activity: "y" },
            { time_of_day: "evening", place: "Unknown Spot", activity: "z" },
          ],
        },
      ],
    };
    const result = assembleItinerary(raw, context);
    expect(result.days.map((d) => d.day)).toEqual([1, 2]);
    expect(result.meta.categories_searched.sort()).toEqual(["historic", "restaurant"]);
    expect(result.meta.total_places_found).toBe(3);
    expect(result.meta.total_itinerary_items).toBe(3);
    expect(result.meta.verified_itinerary_items).toBe(2);
    expect(result.meta.geocoded_destination.display_name).toBe("Rome, Italy");
  });

  test("handles an empty/missing days array without throwing", () => {
    const result = assembleItinerary({ destination: "Nowhere" }, { geocodedPlaces: [], searchResults: [] });
    expect(result.days).toEqual([]);
    expect(result.meta.total_itinerary_items).toBe(0);
    expect(result.meta.geocoded_destination).toBeNull();
  });
});
