import { useEffect, useState } from "react";
import { api } from "../api";
import TripTrace from "./TripTrace.jsx";

export default function TripResult({ tripId, initialRun, initialSteps }) {
  const [run, setRun] = useState(initialRun || null);
  const [steps, setSteps] = useState(initialSteps || null);
  const [showTrace, setShowTrace] = useState(false);
  const [loading, setLoading] = useState(!initialRun);

  useEffect(() => {
    if (initialRun && initialSteps) return;
    let cancelled = false;
    setLoading(true);
    api
      .getTripSteps(tripId)
      .then(({ run, steps }) => {
        if (!cancelled) {
          setRun(run);
          setSteps(steps);
        }
      })
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [tripId]);

  if (loading) return <p className="muted">Loading trip...</p>;
  if (!run) return <p className="muted">Trip not found.</p>;

  return (
    <div className="card">
      <h2>Trip request</h2>
      <p className="request-text">"{run.request_text}"</p>
      <p>
        Status: <span className={`status-pill status-${run.status}`}>{run.status}</span>
      </p>

      {run.status === "failed" && <p className="error-text">The agent run failed: {run.error}</p>}

      {run.status === "completed" && run.result && (
        <div className="itinerary">
          <h3>{run.result.destination}</h3>
          {run.result.summary && <p className="muted">{run.result.summary}</p>}
          {run.result.meta && (
            <p className="muted meta-line">
              {run.result.meta.verified_itinerary_items}/{run.result.meta.total_itinerary_items} itinerary items
              verified against {run.result.meta.total_places_found} real places found across{" "}
              {run.result.meta.categories_searched.join(", ")}.
            </p>
          )}
          {run.result.days.map((day) => (
            <div className="day-block" key={day.day}>
              <h4>
                Day {day.day} {day.theme ? `- ${day.theme}` : ""}
              </h4>
              <ul>
                {day.items.map((item, idx) => (
                  <li key={idx}>
                    <strong>{item.time_of_day}:</strong> {item.activity} at <em>{item.place}</em>{" "}
                    {item.verified ? (
                      <span className="verified-badge" title="Backed by a real search result">
                        verified
                      </span>
                    ) : (
                      <span className="unverified-badge" title="Not matched to a real search result">
                        unverified
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}

      <button className="link-button" onClick={() => setShowTrace((v) => !v)}>
        {showTrace ? "Hide" : "Show"} agent step trace ({steps ? steps.length : 0} step
        {steps && steps.length === 1 ? "" : "s"})
      </button>
      {showTrace && <TripTrace steps={steps} />}
    </div>
  );
}
