import { useEffect, useState } from "react";
import { api } from "../api";

export default function TripList({ onSelect, refreshKey }) {
  const [trips, setTrips] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    api
      .listTrips()
      .then(({ runs }) => !cancelled && setTrips(runs))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [refreshKey]);

  if (loading) return <p className="muted">Loading your trips...</p>;
  if (trips.length === 0) return <p className="muted">No trips yet - plan one above.</p>;

  return (
    <div className="card">
      <h2>My trips</h2>
      <ul className="trip-list">
        {trips.map((t) => (
          <li key={t.id}>
            <button className="trip-list-item" onClick={() => onSelect(t.id)}>
              <span className="trip-list-text">{t.request_text}</span>
              <span className={`status-pill status-${t.status}`}>{t.status}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
