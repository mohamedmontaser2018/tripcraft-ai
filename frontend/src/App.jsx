import { useState } from "react";
import { getToken, clearToken } from "./api";
import AuthForm from "./components/AuthForm.jsx";
import TripForm from "./components/TripForm.jsx";
import TripList from "./components/TripList.jsx";
import TripResult from "./components/TripResult.jsx";

export default function App() {
  const [authed, setAuthed] = useState(!!getToken());
  const [selectedTripId, setSelectedTripId] = useState(null);
  const [lastSubmission, setLastSubmission] = useState(null); // { run, steps }
  const [refreshKey, setRefreshKey] = useState(0);

  function handleLogout() {
    clearToken();
    setAuthed(false);
    setSelectedTripId(null);
    setLastSubmission(null);
  }

  function handleSubmitted(run, steps) {
    setLastSubmission({ run, steps });
    setSelectedTripId(run.id);
    setRefreshKey((k) => k + 1);
  }

  return (
    <div className="app-shell">
      <header className="app-header">
        <h1>TripCraft AI</h1>
        <p className="tagline">An auditable AI trip-planning agent - every tool call is logged and replayable.</p>
        {authed && (
          <button className="link-button logout-button" onClick={handleLogout}>
            Log out
          </button>
        )}
      </header>

      {!authed ? (
        <AuthForm onAuthed={() => setAuthed(true)} />
      ) : (
        <main className="app-main">
          <TripForm onSubmitted={handleSubmitted} />
          <TripList
            refreshKey={refreshKey}
            onSelect={(id) => {
              setSelectedTripId(id);
              setLastSubmission(null);
            }}
          />
          {selectedTripId && (
            <TripResult
              key={selectedTripId}
              tripId={selectedTripId}
              initialRun={lastSubmission && lastSubmission.run.id === selectedTripId ? lastSubmission.run : null}
              initialSteps={lastSubmission && lastSubmission.run.id === selectedTripId ? lastSubmission.steps : null}
            />
          )}
        </main>
      )}
    </div>
  );
}
