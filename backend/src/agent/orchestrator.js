// The agent orchestration loop: this is the heart of the project.
//
// It drives a genuine multi-step tool-calling loop (not a single fixed
// call): ask the decision provider what to do next, execute whatever tools
// it asks for, feed the results back, and repeat until the model decides
// it has enough information and calls the terminal `finalize_itinerary`
// tool. Every single step - each tool call with its arguments and result,
// and the final assembled itinerary - is persisted to workflow_steps in
// order as it happens, so a run can be replayed/audited afterwards via
// GET /api/trips/:id/steps even if it fails partway through.
//
// The loop is intentionally decoupled from OpenAI itself via two injected
// seams:
//   - getNextMessage(messages, toolDefs): decides what the agent does next
//   - toolRegistry: what tools exist and how to execute them
// which is what lets tests drive this exact control flow deterministically
// with scripted decisions/results instead of hitting OpenAI or the network.

const workflowStore = require("../db/workflowStore");
const { SYSTEM_PROMPT } = require("./decisionProvider");
const { assembleItinerary } = require("./itineraryAssembly");

const DEFAULT_MAX_ITERATIONS = 8;

function parseArguments(rawArguments) {
  if (rawArguments == null) return {};
  if (typeof rawArguments === "object") return rawArguments;
  try {
    return JSON.parse(rawArguments);
  } catch {
    return {};
  }
}

async function runTripAgent({
  pool,
  userId,
  requestText,
  getNextMessage,
  toolRegistry,
  model = "unspecified",
  maxIterations = DEFAULT_MAX_ITERATIONS,
}) {
  const run = await workflowStore.createRun(pool, { userId, requestText, model });

  const messages = [
    { role: "system", content: SYSTEM_PROMPT },
    { role: "user", content: requestText },
  ];
  const toolDefs = Object.values(toolRegistry).map((t) => t.definition);

  // Context accumulated across the run purely to feed itinerary assembly -
  // this is how the final answer gets grounded in what was actually found.
  const context = { geocodedPlaces: [], searchResults: [] };

  let stepNumber = 0;

  const finish = async (outcome) => {
    const steps = await workflowStore.getStepsForRun(pool, run.id);
    return { run: outcome, steps };
  };

  const recordFailure = async (errorMessage, extraStep) => {
    if (extraStep) {
      stepNumber += 1;
      await workflowStore.addStep(pool, { runId: run.id, stepNumber, ...extraStep });
    }
    const failedRun = await workflowStore.failRun(pool, run.id, errorMessage);
    return finish(failedRun);
  };

  for (let iteration = 0; iteration < maxIterations; iteration++) {
    let assistantMessage;
    try {
      assistantMessage = await getNextMessage(messages, toolDefs);
    } catch (err) {
      return recordFailure(`Decision provider failed: ${err.message || err}`, {
        stepType: "error",
        status: "error",
        error: err.message || String(err),
      });
    }
    messages.push(assistantMessage);

    const toolCalls = assistantMessage.tool_calls;
    if (!toolCalls || toolCalls.length === 0) {
      return recordFailure("Agent stopped without calling finalize_itinerary", {
        stepType: "error",
        status: "error",
        error: "Model returned a final message with no tool calls before finalizing",
      });
    }

    let finalizedArgs = null;

    for (const call of toolCalls) {
      const toolName = call.function.name;
      const args = parseArguments(call.function.arguments);
      const tool = toolRegistry[toolName];

      if (!tool) {
        stepNumber += 1;
        return recordFailure(`Unknown tool "${toolName}" requested by model`, {
          stepType: "error",
          toolName,
          arguments: args,
          status: "error",
          error: `No such tool: ${toolName}`,
        });
      }

      let result;
      try {
        result = await tool.execute(args);
      } catch (err) {
        stepNumber += 1;
        return recordFailure(`Tool "${toolName}" failed: ${err.message || err}`, {
          stepType: "tool_call",
          toolName,
          arguments: args,
          status: "error",
          error: err.message || String(err),
        });
      }

      // The terminal tool (finalize_itinerary) doesn't get its own
      // "tool_call" step: its output is what the "final" step below
      // records (after assembly/verification), so recording it twice would
      // just duplicate the same data under two step types.
      if (!tool.terminal) {
        stepNumber += 1;
        await workflowStore.addStep(pool, {
          runId: run.id,
          stepNumber,
          stepType: "tool_call",
          toolName,
          arguments: args,
          result,
          status: "success",
        });
      }

      messages.push({
        role: "tool",
        tool_call_id: call.id,
        content: JSON.stringify(result),
      });

      if (toolName === "geocode_place") context.geocodedPlaces.push(result);
      if (toolName === "search_nearby_places") context.searchResults.push(result);
      if (tool.terminal) finalizedArgs = result;
    }

    if (finalizedArgs) {
      const assembled = assembleItinerary(finalizedArgs, context);
      stepNumber += 1;
      await workflowStore.addStep(pool, {
        runId: run.id,
        stepNumber,
        stepType: "final",
        result: assembled,
        status: "success",
      });
      const completedRun = await workflowStore.completeRun(pool, run.id, assembled);
      return finish(completedRun);
    }
  }

  return recordFailure(`Agent exceeded max iterations (${maxIterations}) without finalizing`, {
    stepType: "error",
    status: "error",
    error: `Exceeded max iterations (${maxIterations})`,
  });
}

module.exports = { runTripAgent, DEFAULT_MAX_ITERATIONS };
