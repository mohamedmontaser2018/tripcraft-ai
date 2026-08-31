// A "decision provider" is the seam between the orchestrator's control flow
// and whatever decides what the agent does next. In production that's a
// real OpenAI chat-completions call with function-calling enabled. In tests
// it's a hand-scripted sequence of decisions, so the orchestration logic
// (looping, persisting steps in order, handling tool failures) can be
// exercised deterministically without spending money or depending on the
// network.
//
// A decision provider is: async (messages, toolDefinitions) => assistantMessage
// where assistantMessage looks like an OpenAI chat message: either
//   { role: "assistant", tool_calls: [{ id, function: { name, arguments } }, ...] }
// or
//   { role: "assistant", content: "..." }  (no tool calls -> orchestrator
//   treats this as the model giving up without finalizing, which is an
//   error state, since a well-behaved run always ends via finalize_itinerary)

const SYSTEM_PROMPT = `You are TripCraft AI, a trip-planning agent.
Given a natural-language trip request, plan a realistic day-by-day itinerary.

You have tools to find real information:
- geocode_place: resolve a place name to coordinates
- search_nearby_places: find real points of interest near coordinates, by category (historic, museum, attraction, restaurant, cafe, park, viewpoint, shopping)

Always start by geocoding the destination. Then search for points of interest
in categories matching the traveler's stated interests (search more than one
category, and search near specific landmarks you found if that makes sense).
Once you have enough real places to build a genuine day-by-day plan, call
finalize_itinerary with the structured itinerary. Only recommend places that
were actually returned by search_nearby_places - do not invent place names.
Keep tool use efficient: a handful of calls is enough, you do not need to
exhaustively search every category.`;

function createLiveDecisionProvider(client, model) {
  return async function getNextMessage(messages, toolDefinitions) {
    const response = await client.chat.completions.create({
      model,
      messages,
      tools: toolDefinitions,
      tool_choice: "auto",
    });
    return response.choices[0].message;
  };
}

/**
 * Build a decision provider that plays back a fixed script of assistant
 * messages, one per call, ignoring its inputs. Throws if called more times
 * than the script has entries (a real bug in the orchestrator - e.g. an
 * infinite loop - would surface as this error in tests).
 */
function createScriptedDecisionProvider(script) {
  let i = 0;
  return async function getNextMessage() {
    if (i >= script.length) {
      throw new Error(`Scripted decision provider exhausted after ${script.length} call(s)`);
    }
    return script[i++];
  };
}

module.exports = {
  SYSTEM_PROMPT,
  createLiveDecisionProvider,
  createScriptedDecisionProvider,
};
