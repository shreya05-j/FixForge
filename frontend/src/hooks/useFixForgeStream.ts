import { useState, useEffect, useCallback, useRef } from 'react';
import { mockScenarios } from '../data/mockScenarios';
import { DemoPlaybackEngine } from '../utils/demoPlayback';
import { API_BASE_URL } from '../config/env';

export interface AgentNode {
  agent: string;
  status: 'pending' | 'running' | 'completed' | 'failed' | 'unverified';
  latency?: number;
  output?: unknown;
}

export interface FixForgeStreamState {
  nodes: Record<string, AgentNode>;
  activeNode: string | null;
  logs: string[];
  chunks: string;
  retryIteration: number;
  retryMessage: string | null;
  isComplete: boolean;
  isStreaming: boolean;  // true while fixer is streaming diff tokens
  confidenceScore: number | null;
  finalDiff: string | null;
  githubComment: string | null;
  error: string | null;
  connectionStatus: 'idle' | 'connecting' | 'connected' | 'reconnecting' | 'closed' | 'error';
  verdict?: 'passed' | 'failed' | 'unverified' | null;
  isDemo?: boolean;
}

interface PersistedSessionSnapshot {
  status: string;
  confidence_score: number;
  patch_diff: string | null;
  attempts: Array<{ status: string; test_logs: string | null }>;
}

const initialState: FixForgeStreamState = {
  nodes: {},
  activeNode: null,
  logs: [],
  chunks: '',
  retryIteration: 0,
  retryMessage: null,
  isComplete: false,
  isStreaming: false,
  confidenceScore: null,
  finalDiff: null,
  githubComment: null,
  error: null,
  connectionStatus: 'idle',
};

const MAX_RECONNECT_ATTEMPTS = 5;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isNodeStatus(value: unknown): value is 'completed' | 'failed' | 'unverified' {
  return value === 'completed' || value === 'failed' || value === 'unverified';
}

export function useFixForgeStream(sessionId: string) {
  const [state, setState] = useState<FixForgeStreamState>(initialState);
  
  const eventSourceRef = useRef<EventSource | null>(null);
  const reconnectTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reconnectAttemptsRef = useRef(0);
  
  const engineRef = useRef<DemoPlaybackEngine | null>(null);

  const connect = useCallback(() => {
    if (!sessionId) {
      setState({ ...initialState });
      return;
    }
    
    // Check if it's a demo scenario
    if (mockScenarios[sessionId]) {
       const scenario = mockScenarios[sessionId];
       engineRef.current?.stop();
       
       const engine = new DemoPlaybackEngine(scenario, (update) => {
         setState(update);
       });
       engineRef.current = engine;
       setState({ ...initialState, isDemo: true, connectionStatus: 'connected' });
       engine.play();
       return;
    }

    // Real SSE Connection
    setState({ ...initialState, isDemo: false, connectionStatus: 'connecting' });
    
    if (eventSourceRef.current) {
      eventSourceRef.current.close();
    }

    const baseUrl = API_BASE_URL;
    const es = new EventSource(`${baseUrl}/api/sessions/${sessionId}/stream`);
    eventSourceRef.current = es;
    const parseEvent = (event: Event): Record<string, unknown> | null => {
      if (eventSourceRef.current !== es) return null;
      const data = (event as MessageEvent).data;
      if (typeof data !== 'string') return null;
      try {
        const parsed: unknown = JSON.parse(data);
        if (isRecord(parsed)) return parsed;
        throw new Error('Expected an object payload.');
      } catch {
        setState(prev => ({ ...prev, error: 'The session stream returned invalid event data.' }));
        return null;
      }
    };

    es.addEventListener('node_start', (e: Event) => {
      const data = parseEvent(e);
      if (!data || typeof data.agent !== 'string') return;
      const agent = data.agent;
      setState(prev => ({
        ...prev,
        connectionStatus: 'connected',
        error: null,
        activeNode: agent,
        nodes: {
          ...prev.nodes,
          [agent]: { agent, status: 'running' }
        }
      }));
    });

    es.addEventListener('node_progress', (e: Event) => {
      const data = parseEvent(e);
      if (!data) return;
      const chunk = data.chunk;
      const logLine = data.log_line;
      if (typeof chunk === 'string') {
        setState(prev => ({
          ...prev,
          connectionStatus: 'connected',
          error: null,
          chunks: prev.chunks + chunk,
          isStreaming: true,
        }));
      }
      if (typeof logLine === 'string') {
        setState(prev => ({
          ...prev,
          connectionStatus: 'connected',
          error: null,
          logs: [...prev.logs, logLine],
        }));
      }
    });

    es.addEventListener('node_complete', (e: Event) => {
      const data = parseEvent(e);
      if (!data || typeof data.agent !== 'string' || !isNodeStatus(data.status)) return;
      const agent = data.agent;
      const status = data.status;
      const output = isRecord(data.output) ? data.output : undefined;
      setState(prev => ({
        ...prev,
        connectionStatus: 'connected',
        nodes: {
          ...prev.nodes,
          [agent]: {
            ...prev.nodes[agent],
            status,
            latency: typeof data.latency === 'number' ? data.latency : undefined,
            output
          }
        },
        finalDiff: agent === 'fixer' && typeof output?.diff === 'string' ? output.diff : prev.finalDiff,
        chunks: '',
        isStreaming: false,
      }));
    });

    es.addEventListener('retry_loop', (e: Event) => {
      const data = parseEvent(e);
      if (!data || typeof data.iteration !== 'number') return;
      const iteration = data.iteration;
      const message = typeof data.message === 'string' ? data.message : null;
      setState(prev => ({
        ...prev,
        connectionStatus: 'connected',
        retryIteration: iteration,
        retryMessage: message,
        nodes: {
          ...prev.nodes,
          verifier: prev.nodes.verifier ? { ...prev.nodes.verifier, status: 'running' } : { agent: 'verifier', status: 'running' }
        }
      }));
    });

    es.addEventListener('pipeline_complete', (e: Event) => {
      const data = parseEvent(e);
      if (!data) return;
      const confidenceScore = typeof data.confidenceScore === 'number'
        ? data.confidenceScore
        : typeof data.confidence_score === 'number'
          ? data.confidence_score
          : null;
      setState(prev => ({
        ...prev,
        isComplete: true,
        activeNode: null,
        isStreaming: false,
        connectionStatus: 'closed',
        error: null,
        finalDiff: typeof data.diff === 'string' ? data.diff : null,
        confidenceScore,
        githubComment: typeof data.githubComment === 'string'
          ? data.githubComment
          : typeof data.github_comment === 'string'
            ? data.github_comment
            : null,
        verdict: data.verdict === 'passed' || data.verdict === 'failed' || data.verdict === 'unverified'
          ? data.verdict
          : data.status === 'unverified'
            ? 'unverified'
            : data.diff
              ? 'passed'
              : 'failed'
      }));
      es.close();
    });

    es.addEventListener('error', (e: Event) => {
      const data = parseEvent(e);
      const error = typeof data?.detail === 'string' ? data.detail : 'The session workflow reported an error.';
      setState(prev => ({ ...prev, connectionStatus: 'error', error }));
      es.close();
    });

    es.onerror = () => {
      if (eventSourceRef.current !== es) return;
      es.close();

      if (reconnectAttemptsRef.current < MAX_RECONNECT_ATTEMPTS) {
        const backoffMs = Math.min(1000 * Math.pow(2, reconnectAttemptsRef.current), 5000);
        reconnectAttemptsRef.current++;
        setState(prev => ({
          ...prev,
          connectionStatus: 'reconnecting',
          error: 'Connection interrupted. Reconnecting to the session stream...',
        }));
        reconnectTimeoutRef.current = setTimeout(connect, backoffMs);
      } else {
        setState(prev => ({
          ...prev,
          connectionStatus: 'error',
          isStreaming: false,
          error: 'Unable to reconnect to the session stream. Refresh the session to try again.',
        }));
      }
    };

    es.onopen = () => {
      if (eventSourceRef.current === es) {
        setState(prev => ({ ...prev, connectionStatus: 'connected', error: null }));
      }
    };
  }, [sessionId]);

  useEffect(() => {
    reconnectAttemptsRef.current = 0;
    connect();

    return () => {
      if (eventSourceRef.current) {
        eventSourceRef.current.close();
      }
      if (reconnectTimeoutRef.current) {
        clearTimeout(reconnectTimeoutRef.current);
      }
      if (engineRef.current) {
        engineRef.current.stop();
      }
    };
  }, [connect]);

  const reconnect = useCallback(() => {
    reconnectAttemptsRef.current = 0;
    if (reconnectTimeoutRef.current) {
      clearTimeout(reconnectTimeoutRef.current);
      reconnectTimeoutRef.current = null;
    }
    eventSourceRef.current?.close();
    connect();
  }, [connect]);

  const restoreFromSession = useCallback((session: PersistedSessionSnapshot) => {
    const finishedStatuses = ['completed', 'failed', 'unverified', 'approved', 'dismissed'];
    if (!finishedStatuses.includes(session.status) || state.isComplete) return;

    eventSourceRef.current?.close();
    const lastAttempt = session.attempts[session.attempts.length - 1];
    const verdict = session.status === 'unverified' || lastAttempt?.status === 'unverified'
      ? 'unverified'
      : session.status === 'failed' || lastAttempt?.status === 'failed'
        ? 'failed'
        : session.patch_diff
          ? 'passed'
          : 'failed';
    const logs = lastAttempt?.test_logs
      ? lastAttempt.test_logs.split(/\r?\n/)
      : [];

    setState(prev => ({
      ...prev,
      isComplete: true,
      isStreaming: false,
      activeNode: null,
      connectionStatus: 'closed',
      error: null,
      finalDiff: session.patch_diff || prev.finalDiff,
      confidenceScore: session.confidence_score,
      verdict,
      retryIteration: Math.max(prev.retryIteration, Math.max(session.attempts.length - 1, 0)),
      logs: logs.length ? logs : prev.logs,
    }));
  }, [state.isComplete]);

  // Method to manually re-trigger demo if needed
  const replayDemo = useCallback(() => {
    if (state.isDemo && engineRef.current) {
      engineRef.current.play();
    }
  }, [state.isDemo]);

  return { ...state, replayDemo, reconnect, restoreFromSession };
}
