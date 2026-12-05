import type {
  AnalysisResult,
  ApplyReplyResponse,
  BriefSectionKey,
  ClientQuestion,
  HealthStatus,
  ProjectBrief,
  RegenerateSectionResponse,
} from "../types/brief";
import type { WorkflowGenerationResponse } from "../types/workflow";

export class ApiClientError extends Error {
  code: string;
  status: number;
  fallbackAvailable: boolean;
  retryable: boolean;

  constructor(
    code: string,
    message: string,
    status: number,
    fallbackAvailable = false,
    retryable = true
  ) {
    super(message);
    this.code = code;
    this.status = status;
    this.fallbackAvailable = fallbackAvailable;
    this.retryable = retryable;
  }
}

export interface StreamAnalyzeOptions {
  useFallback?: boolean;
  onStage?: (stage: string, message: string) => void;
  onPartial?: (partial: Partial<AnalysisResult>) => void;
  signal?: AbortSignal;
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
  options?: {
    useWebResearch?: boolean;
    useFallback?: boolean;
    signal?: AbortSignal;
  }
): Promise<AnalysisResult> {
  let res: Response;
  try {
    res = await fetch("/api/analyze", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        client_request: clientRequest,
        use_web_research: options?.useWebResearch ?? true,
        use_fallback: Boolean(options?.useFallback),
      }),
      signal: options?.signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      throw err;
    }
    throw new ApiClientError(
      "BACKEND_UNREACHABLE",
      "Network error while contacting the BriefReady backend. Check that the server is running and try again.",
      0,
      false,
      true
    );
  }

  const data = await parseJsonSafe(res);
  if (!res.ok) {
    const code = typeof data?.error === "string" ? data.error : "ANALYSIS_FAILED";
    const msg =
      typeof data?.message === "string"
        ? data.message
        : "Analysis failed due to a server error.";
    throw new ApiClientError(
      code,
      msg,
      res.status,
      Boolean(data?.fallback_available),
      Boolean(data?.retryable ?? true)
    );
  }
  if (!data || typeof data.original_request !== "string") {
    throw new ApiClientError(
      "MALFORMED_RESPONSE",
      "Server returned an incomplete analysis payload.",
      res.status,
      true,
      true
    );
  }
  return data as unknown as AnalysisResult;
}

function parseSseFrame(rawFrame: string): { event: string; data: unknown } | null {
  const lines = rawFrame.split("\n");
  let eventName = "message";
  const dataLines: string[] = [];

  for (const line of lines) {
    if (!line || line.startsWith(":")) continue;
    if (line.startsWith("event:")) {
      eventName = line.slice(6).trim();
    } else if (line.startsWith("data:")) {
      dataLines.push(line.slice(5).trimStart());
    }
  }

  if (dataLines.length === 0) return null;
  const rawJson = dataLines.join("\n");
  try {
    return { event: eventName, data: JSON.parse(rawJson) as unknown };
  } catch {
    return null;
  }
}

export async function analyzeClientRequestStream(
  clientRequest: string,
  options: StreamAnalyzeOptions = {}
): Promise<AnalysisResult> {
  if (options.useFallback) {
    options.onStage?.("fallback", "Running basic offline review…");
    return analyzeClientRequest(clientRequest, {
      useWebResearch: false,
      useFallback: true,
      signal: options.signal,
    });
  }

  let res: Response;
  try {
    res = await fetch("/api/analyze/stream", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        client_request: clientRequest,
        use_web_research: true,
        use_fallback: false,
      }),
      signal: options.signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      throw err;
    }
    throw new ApiClientError(
      "BACKEND_UNREACHABLE",
      "Network error while contacting the BriefReady backend. Check that the server is running and try again.",
      0,
      false,
      true
    );
  }

  if (!res.ok) {
    const errData = await parseJsonSafe(res);
    const code = typeof errData?.error === "string" ? errData.error : "ANALYSIS_FAILED";
    const msg =
      typeof errData?.message === "string"
        ? errData.message
        : "Analysis failed due to a server error.";
    throw new ApiClientError(
      code,
      msg,
      res.status,
      Boolean(errData?.fallback_available),
      Boolean(errData?.retryable ?? true)
    );
  }

  if (!res.body) {
    return analyzeClientRequest(clientRequest, {
      useWebResearch: true,
      signal: options.signal,
    });
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let finalResult: AnalysisResult | null = null;

  const handleFrame = (frame: { event: string; data: unknown }) => {
    const payload = frame.data as Record<string, unknown> | null;
    if (!payload || typeof payload !== "object") return;

    if (frame.event === "stage") {
      const stage = typeof payload.stage === "string" ? payload.stage : "";
      const message = typeof payload.message === "string" ? payload.message : "";
      if (message) {
        options.onStage?.(stage, message);
      }
      return;
    }

    if (frame.event === "partial") {
      options.onPartial?.(payload as Partial<AnalysisResult>);
      return;
    }

    if (frame.event === "error") {
      const code = typeof payload.error === "string" ? payload.error : "ANALYSIS_FAILED";
      const message =
        typeof payload.message === "string"
          ? payload.message
          : "Analysis did not complete. Please retry or run a basic offline review.";
      throw new ApiClientError(
        code,
        message,
        502,
        Boolean(payload.fallback_available ?? true),
        Boolean(payload.retryable ?? true)
      );
    }

    if (frame.event === "result" && typeof payload.original_request === "string") {
      finalResult = payload as unknown as AnalysisResult;
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    buffer = buffer.replace(/\r\n/g, "\n");

    let sepIdx = buffer.indexOf("\n\n");
    while (sepIdx !== -1) {
      const rawFrame = buffer.slice(0, sepIdx);
      buffer = buffer.slice(sepIdx + 2);
      const parsed = parseSseFrame(rawFrame);
      if (parsed) handleFrame(parsed);
      sepIdx = buffer.indexOf("\n\n");
    }
  }

  buffer += decoder.decode();
  buffer = buffer.replace(/\r\n/g, "\n").trim();
  if (buffer) {
    for (const rawFrame of buffer.split("\n\n")) {
      const parsed = parseSseFrame(rawFrame);
      if (parsed) handleFrame(parsed);
    }
  }

  if (!finalResult) {
    throw new ApiClientError(
      "STREAM_INCOMPLETE",
      "The AI analysis stream ended before completion. Retry or run a basic offline review.",
      502,
      true,
      true
    );
  }

  return finalResult;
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

export async function generateWorkflows(
  analysis: AnalysisResult,
  currentBrief: ProjectBrief,
  currentDeliverables: AnalysisResult["deliverables"],
  options: { useFallback?: boolean; signal?: AbortSignal } = {}
): Promise<WorkflowGenerationResponse> {
  let res: Response;
  try {
    res = await fetch("/api/workflows/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        original_request: analysis.original_request,
        project_type: analysis.project_type,
        confirmed_requirements: analysis.confirmed_requirements,
        unclear_statements: analysis.unclear_statements,
        missing_information: analysis.missing_information,
        pending_decisions: analysis.pending_decisions,
        deliverables: currentDeliverables,
        project_brief: currentBrief,
        use_fallback: Boolean(options.useFallback),
      }),
      signal: options.signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      throw err;
    }
    throw new ApiClientError(
      "BACKEND_UNREACHABLE",
      "Network error while generating workflows. Check connectivity and try again.",
      0,
      true,
      true
    );
  }

  const data = await parseJsonSafe(res);
  if (!res.ok) {
    const code = typeof data?.error === "string" ? data.error : "WORKFLOW_FAILED";
    const msg =
      typeof data?.message === "string"
        ? data.message
        : "Unable to generate workflow structure.";
    throw new ApiClientError(
      code,
      msg,
      res.status,
      Boolean(data?.fallback_available ?? true),
      Boolean(data?.retryable ?? true)
    );
  }

  if (!data || !Array.isArray(data.workflows)) {
    throw new ApiClientError(
      "MALFORMED_RESPONSE",
      "Server returned an incomplete workflow payload.",
      res.status,
      true,
      true
    );
  }
  return data as unknown as WorkflowGenerationResponse;
}

export async function applyClientReply(
  clientReply: string,
  analysis: AnalysisResult,
  currentQuestions: ClientQuestion[],
  options: { useFallback?: boolean; signal?: AbortSignal } = {}
): Promise<ApplyReplyResponse> {
  let res: Response;
  try {
    res = await fetch("/api/apply-reply", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        client_reply: clientReply,
        original_request: analysis.original_request,
        confirmed_requirements: analysis.confirmed_requirements,
        unclear_statements: analysis.unclear_statements,
        missing_information: analysis.missing_information,
        pending_decisions: analysis.pending_decisions,
        client_questions: currentQuestions,
        use_fallback: Boolean(options.useFallback),
      }),
      signal: options.signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      throw err;
    }
    throw new ApiClientError(
      "BACKEND_UNREACHABLE",
      "Network error while evaluating client reply. Check connection and retry.",
      0,
      true,
      true
    );
  }

  const data = await parseJsonSafe(res);
  if (!res.ok) {
    const code = typeof data?.error === "string" ? data.error : "APPLY_REPLY_FAILED";
    const msg =
      typeof data?.message === "string"
        ? data.message
        : "Unable to evaluate client reply right now.";
    throw new ApiClientError(
      code,
      msg,
      res.status,
      Boolean(data?.fallback_available ?? true),
      Boolean(data?.retryable ?? true)
    );
  }

  if (!data || !Array.isArray(data.proposals)) {
    throw new ApiClientError(
      "MALFORMED_RESPONSE",
      "Server returned an incomplete reply evaluation payload.",
      res.status,
      true,
      true
    );
  }
  return data as unknown as ApplyReplyResponse;
}
