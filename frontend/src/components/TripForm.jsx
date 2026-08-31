import { useState } from "react";
import { api } from "../api";

const EXAMPLE = "3 days in Rome, Italy. I love ancient history and simple Italian food. Moderate budget.";

export default function TripForm({ onSubmitted }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  async function handleSubmit(e) {
    e.preventDefault();
    if (!text.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const { run, steps } = await api.submitTrip(text.trim());
      onSubmitted(run, steps);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card">
      <h2>Plan a trip</h2>
      <p className="muted">
        Describe your trip in plain language. The agent will geocode your destination, search real
        points of interest, and build a day-by-day plan - this can take a little while since it makes
        several real tool calls.
      </p>
      <form onSubmit={handleSubmit}>
        <textarea
          rows={3}
          placeholder={EXAMPLE}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        {error && <p className="error-text">{error}</p>}
        <button type="submit" disabled={busy}>
          {busy ? "Planning (agent is running)..." : "Plan my trip"}
        </button>
      </form>
    </div>
  );
}
