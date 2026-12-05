import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import { App } from "./App";
import { ErrorBoundary } from "./components/ErrorBoundary";

function resetSavedStorageAndReload(): void {
  try {
    window.localStorage.removeItem("briefready_saved_workspace_v2");
  } catch {
    // Ignore storage access errors gracefully.
  }
  window.location.reload();
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ErrorBoundary
      title="BriefReady encountered a display issue"
      resetLabel="Reset Workspace & Reload"
      onReset={resetSavedStorageAndReload}
    >
      <App />
    </ErrorBoundary>
  </StrictMode>
);
