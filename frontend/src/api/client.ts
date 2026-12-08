import { API_BASE_URL } from '../config/env';

export interface HealthInfo {
  status: string;
  service: string;
  overall_mode: 'LIVE' | 'PARTIAL' | 'FALLBACK';
  llm_mode: 'live' | 'fallback';
  docker_mode: 'live' | 'unavailable';
  sandbox_image: 'present' | 'missing';
  github_mode: 'dry_run' | 'live';
  details?: {
    llm?: { model?: string; detail?: string };
    docker?: { mode?: string; detail?: string };
    sandbox_image_name?: string;
  };
}

export interface SessionSummary {
  id: string;
  status: string;
  repository: string;
  branch: string;
  llm_mode: string;
  docker_mode: string;
  failure_classification: string;
  confidence_score: number;
  created_at: string;
}

export interface SessionAttempt {
  id: string;
  attempt_number: number;
  status: string;
  source: string;
  model_name: string | null;
  tokens_used: number;
  latency_sec: number;
  patch_diff: string | null;
  test_logs: string | null;
  created_at: string;
}

export interface SessionDetails extends SessionSummary {
  patch_diff: string | null;
  diagnosis: {
    failure_classification: string;
    severity_rating: string;
    source: string;
    model_name: string | null;
    tokens_used: number;
    latency_sec: number;
    ast_context: {
      error?: string;
      source_files_read?: string[];
      functions?: Array<{ name: string; start_line: number; end_line: number }>;
      classes?: Array<{ name: string; start_line: number; end_line: number }>;
    } | null;
    diff_trees: {
      root_cause?: string;
      plan?: string;
      target_files?: string[];
    } | null;
  } | null;
  metrics: {
    overall_score: number;
    compilation_confidence: number;
    test_pass_confidence: number;
    semantic_preservation_score: number;
  } | null;
  attempts: SessionAttempt[];
  updated_at: string;
}

export interface MemoryFix {
  id: string;
  repo: string;
  file: string;
  severity: string;
  similarity: number | null;
  distance: number | null;
  distance_metric: string;
  description: string;
  diff: string;
}

export interface MemoryStats {
  status: string;
  persist_dir: string;
  history_count: number;
  code_chunks_count: number;
  embedding_dimensions: number;
  collections: string[];
  distance_metric: string;
}

export interface ChatMessage {
  role: 'user' | 'assistant' | 'system';
  content: string;
}

export interface ChatRequest {
  message: string;
  session_id: string | null;
  history: ChatMessage[];
  demo_context: Record<string, unknown> | null;
}

export interface ChatResponse {
  reply: string;
  session_id: string | null;
  source: 'llm' | 'semantic_engine';
  problem_summary: string | null;
  solution_summary: string | null;
}

export class ApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

function getErrorMessage(body: unknown, status: number): string {
  if (typeof body === 'object' && body !== null && 'detail' in body) {
    const detail = body.detail;
    if (typeof detail === 'string') return detail;
    if (Array.isArray(detail)) {
      return detail
        .map((item) =>
          typeof item === 'object' && item !== null && 'msg' in item
            ? String(item.msg)
            : String(item),
        )
        .join('; ');
    }
  }
  return `Request failed (${status})`;
}

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, init);
  } catch {
    throw new ApiError('Cannot reach the FixForge API. Check that the backend is running.', 0);
  }

  const text = await response.text();
  let body: unknown = null;
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      body = text;
    }
  }

  if (!response.ok) {
    throw new ApiError(getErrorMessage(body, response.status), response.status);
  }
  if (body === null) {
    throw new ApiError('The FixForge API returned an empty response.', response.status);
  }
  return body as T;
}

function jsonBody(value: unknown): Pick<RequestInit, 'headers' | 'body'> {
  return {
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(value),
  };
}

export const api = {
  getHealth: () => requestJson<HealthInfo>('/api/health'),
  listSessions: () => requestJson<SessionSummary[]>('/api/sessions'),
  getSession: (sessionId: string) =>
    requestJson<SessionDetails>(`/api/sessions/${encodeURIComponent(sessionId)}`),
  startSession: (url: string) =>
    requestJson<{ session_id: string; status: string; url: string; docker: { mode: string; image?: string; detail?: string } }>(
      '/api/sessions/start',
      { method: 'POST', ...jsonBody({ url }) },
    ),
  sessionAction: (sessionId: string, action: 'approve_pr' | 'request_retry' | 'dismiss', guidance?: string) =>
    requestJson<{ status: string; action: string; session_id: string }>(
      `/api/sessions/${encodeURIComponent(sessionId)}/action`,
      { method: 'POST', ...jsonBody({ action, guidance }) },
    ),
  getMemoryStats: () => requestJson<MemoryStats>('/api/memory/stats'),
  getMemoryFixes: (query = '', limit = 20) => {
    const params = new URLSearchParams({ limit: String(limit) });
    if (query.trim()) params.set('query', query.trim());
    return requestJson<MemoryFix[]>(`/api/memory/fixes?${params.toString()}`);
  },
  indexMemoryFix: (fix: { repo: string; description: string; diff: string; file: string; severity: string }) =>
    requestJson<{ status: string; id: string }>('/api/memory/index', {
      method: 'POST',
      ...jsonBody(fix),
    }),
  chat: (payload: ChatRequest) =>
    requestJson<ChatResponse>('/api/chat', {
      method: 'POST',
      ...jsonBody(payload),
    }),
};
