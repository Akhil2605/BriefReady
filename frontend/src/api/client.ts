import type {
  AnalysisResult,
  BriefSectionKey,
  HealthStatus,
  ProjectBrief,
  RegenerateSectionResponse,
} from "../types/brief";

export class ApiClientError extends Error {
  code: string;
  status: number;

  constructor(code: string, message: string, status: number) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

async function parseJsonSafe(res: Response): Promise<Record<string, unknown> | null> {
  try {
    return (await res.json()) as Record<string, unknown>;
  } catch {
    return null;
  }
}

export async function fetchHealth(signal?: AbortSignal): Promise<HealthStatus> {
  let res: Response;
  try {
    res = await fetch("/api/health", { signal });
  } catch {
    throw new ApiClientError(
      "BACKEND_UNREACHABLE",
      "Cannot reach the BriefReady backend server.",
      0
    );
  }
  const data = await parseJsonSafe(res);
  if (!res.ok || !data) {
    throw new ApiClientError(
      "HEALTH_CHECK_FAILED",
      "Backend health check returned an invalid response.",
      res.status
    );
  }
  return data as unknown as HealthStatus;
}

export async function analyzeClientRequest(
  clientRequest: string,
  useWebResearch: boolean,
  signal?: AbortSignal
): Promise<AnalysisResult> {
  let res: Response;
  try {
    res = await fetch("/api/analyze", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        client_request: clientRequest,
        use_web_research: useWebResearch,
      }),
      signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      throw err;
    }
    throw new ApiClientError(
      "BACKEND_UNREACHABLE",
      "Network error while contacting the BriefReady backend. Check that the server is running and try again.",
      0
    );
  }

  const data = await parseJsonSafe(res);
  if (!res.ok) {
    const code = typeof data?.error === "string" ? data.error : "ANALYSIS_FAILED";
    const msg =
      typeof data?.message === "string"
        ? data.message
        : "Analysis failed due to a server error.";
    throw new ApiClientError(code, msg, res.status);
  }
  if (!data || typeof data.original_request !== "string") {
    throw new ApiClientError(
      "MALFORMED_RESPONSE",
      "Server returned an incomplete analysis payload.",
      res.status
    );
  }
  return data as unknown as AnalysisResult;
}

export async function regenerateBriefSection(
  sectionKey: BriefSectionKey,
  analysis: AnalysisResult,
  currentBrief: ProjectBrief
): Promise<RegenerateSectionResponse> {
  let res: Response;
  try {
    res = await fetch("/api/regenerate-section", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        section_key: sectionKey,
        original_request: analysis.original_request,
        current_brief: currentBrief,
        confirmed_requirements: analysis.confirmed_requirements,
        unclear_statements: analysis.unclear_statements,
        missing_information: analysis.missing_information,
        pending_decisions: analysis.pending_decisions,
      }),
    });
  } catch {
    throw new ApiClientError(
      "BACKEND_UNREACHABLE",
      "Network error while regenerating section.",
      0
    );
  }

  const data = await parseJsonSafe(res);
  if (!res.ok || !data || typeof data.content !== "string") {
    const code = typeof data?.error === "string" ? data.error : "REGENERATE_FAILED";
    const msg =
      typeof data?.message === "string"
        ? data.message
        : "Could not regenerate this brief section.";
    throw new ApiClientError(code, msg, res.status);
  }
  return data as unknown as RegenerateSectionResponse;
}
