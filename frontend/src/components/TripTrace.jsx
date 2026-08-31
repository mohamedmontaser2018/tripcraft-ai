import { useState } from "react";

// Renders the full auditable step trace of an agent run: each real tool
// call the agent made, with its arguments and result, in order - this is
// the "workflow automation" angle made visible, not just the final answer.
export default function TripTrace({ steps }) {
  const [expanded, setExpanded] = useState({});

  if (!steps || steps.length === 0) {
    return <p className="muted">No steps recorded.</p>;
  }

  return (
    <ol className="trace-list">
      {steps.map((step) => {
        const isOpen = !!expanded[step.id];
        const label =
          step.step_type === "final"
            ? "Final itinerary assembled"
            : step.step_type === "error"
            ? "Agent stopped"
            : `Called tool: ${step.tool_name}`;
        return (
          <li key={step.id} className={`trace-step trace-${step.status}`}>
            <button
              className="trace-header"
              onClick={() => setExpanded((prev) => ({ ...prev, [step.id]: !prev[step.id] }))}
            >
              <span className="trace-step-number">#{step.step_number}</span>
              <span className="trace-label">{label}</span>
              <span className={`trace-status trace-status-${step.status}`}>{step.status}</span>
              <span className="trace-chevron">{isOpen ? "▾" : "▸"}</span>
            </button>
            {isOpen && (
              <div className="trace-body">
                {step.arguments && (
                  <div>
                    <div className="trace-subheading">Arguments</div>
                    <pre>{JSON.stringify(step.arguments, null, 2)}</pre>
                  </div>
                )}
                {step.result && (
                  <div>
                    <div className="trace-subheading">Result</div>
                    <pre>{JSON.stringify(step.result, null, 2)}</pre>
                  </div>
                )}
                {step.error && (
                  <div>
                    <div className="trace-subheading">Error</div>
                    <pre className="error-text">{step.error}</pre>
                  </div>
                )}
                <div className="trace-timestamp">{new Date(step.created_at).toLocaleString()}</div>
              </div>
            )}
          </li>
        );
      })}
    </ol>
  );
}
