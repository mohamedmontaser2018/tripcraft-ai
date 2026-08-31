// REAL tests against the free, keyless Nominatim (geocoding) and Overpass
// (POI search) APIs. No API key involved, no cost - genuine public
// infrastructure. Per their usage policies we keep the request count small
// and add a short delay between consecutive real calls.
require("dotenv").config();
const { geocodePlace, searchNearbyPlaces, ToolError } = require("../agent/tools");

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

describe("real Nominatim geocoding", () => {
  test("geocodes a well-known city to sensible coordinates", async () => {
    const result = await geocodePlace({ place_name: "Rome, Italy" });
    expect(result.lat).toBeGreaterThan(41.5);
    expect(result.lat).toBeLessThan(42.2);
    expect(result.lon).toBeGreaterThan(12.0);
    expect(result.lon).toBeLessThan(13.0);
    expect(result.display_name.toLowerCase()).toContain("rom");
  });

  test("rejects a missing place_name before ever hitting the network", async () => {
    await expect(geocodePlace({})).rejects.toThrow(ToolError);
  });

  test("throws a clear ToolError for a nonsense place name", async () => {
    await sleep(2500);
    await expect(
      geocodePlace({ place_name: "zzqxx9999nonexistentplacequery12345" })
    ).rejects.toThrow(/No geocoding result/);
  });
});

describe("real Overpass POI search", () => {
  test("finds real historic points of interest near the Colosseum", async () => {
    await sleep(2500);
    // Colosseum coordinates
    const result = await searchNearbyPlaces({ lat: 41.8902, lon: 12.4922, category: "historic", radius_meters: 1000 });
    expect(result.category).toBe("historic");
    expect(result.count).toBeGreaterThan(0);
    expect(result.places.length).toBeGreaterThan(0);
    for (const place of result.places) {
      expect(typeof place.name).toBe("string");
      expect(place.name.length).toBeGreaterThan(0);
      expect(typeof place.lat).toBe("number");
      expect(typeof place.lon).toBe("number");
    }
  });

  test("finds real restaurants near central Rome", async () => {
    await sleep(2500);
    const result = await searchNearbyPlaces({ lat: 41.9028, lon: 12.4964, category: "restaurant", radius_meters: 1200 });
    expect(result.count).toBeGreaterThan(0);
    expect(result.places.every((p) => p.category === "restaurant")).toBe(true);
  });

  test("rejects an unsupported category before ever hitting the network", async () => {
    await expect(searchNearbyPlaces({ lat: 0, lon: 0, category: "not_a_real_category" })).rejects.toThrow(
      /Unsupported category/
    );
  });

  test("returns zero results (not an error) for an obscure category far from anything, in the middle of the ocean", async () => {
    await sleep(2500);
    const result = await searchNearbyPlaces({ lat: 0, lon: -140, category: "museum", radius_meters: 200 });
    expect(result.count).toBe(0);
    expect(result.places).toEqual([]);
  });
});
