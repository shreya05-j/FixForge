import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useFixForgeStream } from './hooks/useFixForgeStream';
import { Toaster, toast } from 'sonner';
import { mockScenarios } from './data/mockScenarios';
import DiffViewer from './components/DiffViewer';
import WorkstationView from './components/WorkstationView';
import TelemetryView from './components/TelemetryView';
import ChromaDBView from './components/ChromaDBView';
import ChatbotView from './components/ChatbotView';
import LandingPage from './components/LandingPage';
import { api, ApiError } from './api/client';
import type { HealthInfo, SessionDetails, SessionSummary } from './api/client';
import './index.css';

const pipelineOrder = [
  'planner',
  'retriever',
  'diagnoser',
  'fixer',
  'verifier',
  'confidence_engine',
  'reporter'
];

type SidebarTab = 'executions' | 'workstation' | 'telemetry' | 'chromadb' | 'chatbot';

export default function App() {
  const [pathname, setPathname] = useState(() => window.location.pathname);

  useEffect(() => {
    const syncPathname = () => setPathname(window.location.pathname);
    window.addEventListener('popstate', syncPathname);
    return () => window.removeEventListener('popstate', syncPathname);
  }, []);

  const navigate = (path: '/' | '/dashboard') => {
    if (window.location.pathname !== path) {
      window.history.pushState({}, '', path);
    }
    setPathname(path);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <>
      {pathname === '/dashboard' ? (
        <div key="dashboard" className="h-full w-full route-entry">
          <Dashboard onHome={() => navigate('/')} />
        </div>
      ) : (
        <div key="landing" className="h-full w-full route-entry">
          <LandingPage onLaunch={() => navigate('/dashboard')} />
        </div>
      )}
    </>
  );
}

function Dashboard({ onHome }: { onHome: () => void }) {
  const [sessionId, setSessionId] = useState<string>('');
  const [activeSession, setActiveSession] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'diff' | 'diagnosis' | 'logs' | 'history'>('diff');
  const [sidebarTab, setSidebarTab] = useState<SidebarTab>('executions');
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [sessionDetails, setSessionDetails] = useState<SessionDetails | null>(null);
  const [isChatWidgetOpen, setIsChatWidgetOpen] = useState(false);
  const [isStartingRun, setIsStartingRun] = useState(false);
  const [isSessionActionPending, setIsSessionActionPending] = useState(false);

  // Interactive States
  const [isNewRunModalOpen, setIsNewRunModalOpen] = useState(false);
  const [newRunUrl, setNewRunUrl] = useState('');
  
  const [activeAgentNode, setActiveAgentNode] = useState<string | null>(null);
  const [diffViewMode, setDiffViewMode] = useState<'unified' | 'split'>('unified');
  const [isAutoScrollEnabled, setIsAutoScrollEnabled] = useState(true);
  const [activeAttemptTab, setActiveAttemptTab] = useState(0);
  
  const [isRetryModalOpen, setIsRetryModalOpen] = useState(false);
  const [retryGuidance, setRetryGuidance] = useState('');
  
  const [isHistoricalFixDrawerOpen, setIsHistoricalFixDrawerOpen] = useState(false);

  const [health, setHealth] = useState<HealthInfo | null>(null);
  const [healthError, setHealthError] = useState<string | null>(null);
  const [sessionsError, setSessionsError] = useState<string | null>(null);
  const [sessionError, setSessionError] = useState<string | null>(null);
  const [isSessionLoading, setIsSessionLoading] = useState(false);

  useEffect(() => {
    if (!isSidebarOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsSidebarOpen(false);
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [isSidebarOpen]);

  const refreshHealth = useCallback(async () => {
    try {
      setHealth(await api.getHealth());
      setHealthError(null);
    } catch (error) {
      setHealthError(error instanceof Error ? error.message : 'Unable to load backend health.');
    }
  }, []);

  const refreshLiveSessions = useCallback(async (showFeedback = false) => {
    try {
      setLiveSessions(await api.listSessions());
      setSessionsError(null);
      if (showFeedback) toast.success('Sessions refreshed.');
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unable to load sessions.';
      setSessionsError(message);
      if (showFeedback) toast.error(message);
    }
  }, []);

  const [liveSessions, setLiveSessions] = useState<SessionSummary[]>([]);

  useEffect(() => {
    void refreshHealth();
    void refreshLiveSessions();
    const healthInterval = window.setInterval(() => void refreshHealth(), 30000);
    const sessionsInterval = window.setInterval(() => void refreshLiveSessions(), 10000);
    return () => {
      window.clearInterval(healthInterval);
      window.clearInterval(sessionsInterval);
    };
  }, [refreshHealth, refreshLiveSessions]);

  useEffect(() => {
    if (!activeSession) {
      setSessionDetails(null);
      setSessionError(null);
      return;
    }
    if (mockScenarios[activeSession]) {
      setSessionDetails(null);
      setSessionError(null);
      setIsSessionLoading(false);
      return;
    }

    let cancelled = false;
    const loadSession = async () => {
      try {
        const details = await api.getSession(activeSession);
        if (!cancelled) {
          setSessionDetails(details);
          setSessionError(null);
        }
      } catch (error) {
        if (!cancelled) {
          setSessionError(error instanceof Error ? error.message : 'Unable to load session details.');
        }
      } finally {
        if (!cancelled) setIsSessionLoading(false);
      }
    };

    setSessionDetails(null);
    setSessionError(null);
    setIsSessionLoading(true);
    void loadSession();
    const interval = window.setInterval(() => void loadSession(), 5000);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
    };
  }, [activeSession]);

  const streamState = useFixForgeStream(activeSession || '');
  const logsEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setActiveAttemptTab(0);
    setActiveTab('diff');
  }, [activeSession]);

  useEffect(() => {
    if (activeSession && sessionDetails && !streamState.isDemo) {
      streamState.restoreFromSession(sessionDetails);
    }
  }, [activeSession, sessionDetails, streamState.isDemo, streamState.restoreFromSession]);

  useEffect(() => {
    if (activeSession && streamState.isComplete && !streamState.isDemo) {
      let cancelled = false;
      void refreshLiveSessions();
      void api.getSession(activeSession).then((details) => {
        if (!cancelled) setSessionDetails(details);
      }).catch((error: unknown) => {
        if (!cancelled) {
          setSessionError(error instanceof Error ? error.message : 'Unable to refresh session details.');
        }
      });
      return () => {
        cancelled = true;
      };
    }
  }, [activeSession, streamState.isComplete, streamState.isDemo, refreshLiveSessions]);

  // Derive scenario data for the UI
  const currentScenario = streamState.isDemo && activeSession ? mockScenarios[activeSession] : null;
  const sessionAttempts = sessionDetails?.attempts || [];
  const historyTabCount = Math.max(sessionAttempts.length, streamState.retryIteration + 1, 1);

  // Auto-scroll logic
  useEffect(() => {
    if (activeTab === 'logs' && isAutoScrollEnabled) {
      logsEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [streamState.logs, activeTab, isAutoScrollEnabled]);

  // Error toast observer
  useEffect(() => {
    if (streamState.error && streamState.connectionStatus === 'error') {
      toast.error(`Stream Error: ${streamState.error}`);
    }
  }, [streamState.error, streamState.connectionStatus]);

  const handleConnect = (e: React.FormEvent) => {
    e.preventDefault();
    if (sessionId.trim()) {
      setActiveSession(sessionId.trim());
      toast.info('Opening session details…');
    }
  };

  const handleNewRun = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newRunUrl.trim() || isStartingRun) return;
    setIsStartingRun(true);
    try {
      toast.info("Triggering new analysis...");
      const data = await api.startSession(newRunUrl.trim());
      setSessionId(data.session_id);
      setActiveSession(data.session_id);
      setIsNewRunModalOpen(false);
      setNewRunUrl('');
      void refreshLiveSessions();
      void refreshHealth();
      if (data.docker?.mode === 'live' && data.docker?.image === 'present') {
        toast.success("Docker sandbox ready. Live analysis started!");
      } else {
        toast.warning(`Live analysis started without Docker verification: ${data.docker?.detail || 'Docker is unavailable.'}`);
      }
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : 'Error starting analysis.');
    } finally {
      setIsStartingRun(false);
    }
  };

  const handleApprove = async () => {
    if (!activeSession) return toast.error("No active session.");
    if (streamState.isDemo) {
      return toast.info("Demo action only: no GitHub changes were made.", { id: 'approve' });
    }
    setIsSessionActionPending(true);
    try {
      toast.loading("Approving PR...", { id: 'approve' });
      await api.sessionAction(activeSession, 'approve_pr');
      toast.success('Fix approved. No pull request was created by this action.', { id: 'approve' });
      void refreshLiveSessions();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to approve this fix.', { id: 'approve' });
    } finally {
      setIsSessionActionPending(false);
    }
  };

  const handleRequestRetry = async () => {
    if (!activeSession) return;
    if (streamState.isDemo) {
      setIsRetryModalOpen(false);
      return toast.info("Demo mode: no backend retry was started.", { id: 'retry' });
    }
    setIsSessionActionPending(true);
    try {
      toast.loading("Requesting retry loop...", { id: 'retry' });
      await api.sessionAction(activeSession, 'request_retry', retryGuidance);
      setIsRetryModalOpen(false);
      setRetryGuidance('');
      streamState.reconnect();
      setActiveTab('logs');
      void refreshLiveSessions();
      toast.success("Retry started. Reconnecting to the live execution stream.", { id: 'retry' });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to request retry.', { id: 'retry' });
    } finally {
      setIsSessionActionPending(false);
    }
  };

  const handleDismiss = async () => {
    if (!activeSession) return;
    if (streamState.isDemo) {
      setActiveSession(null);
      setSessionId('');
      toast.info('Demo session dismissed.');
      return;
    }

    setIsSessionActionPending(true);
    try {
      await api.sessionAction(activeSession, 'dismiss');
      setActiveSession(null);
      setSessionId('');
      void refreshLiveSessions();
      toast.success('Session dismissed.');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to dismiss session.');
    } finally {
      setIsSessionActionPending(false);
    }
  };

  const copyDiff = () => {
    if (streamState.finalDiff) {
      navigator.clipboard.writeText(streamState.finalDiff);
      toast.success("Diff copied to clipboard!");
    } else {
      toast.error("No diff available to copy.");
    }
  };

  const downloadPatch = () => {
    if (streamState.finalDiff) {
      const blob = new Blob([streamState.finalDiff], { type: 'text/plain' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'fixforge_solution.patch';
      a.click();
      URL.revokeObjectURL(url);
      toast.success("Patch downloaded!");
    }
  };

  const copyLogs = () => {
    if (streamState.logs.length) {
      navigator.clipboard.writeText(streamState.logs.join('\n'));
      toast.success("Logs copied to clipboard!");
    }
  };

  return (
    <div className="flex flex-col h-screen w-screen overflow-hidden bg-background text-on-surface font-body-md text-body-md">
      <Toaster position="bottom-right" theme="dark" />

      {/* TopNavBar */}
      <header className="relative z-50 flex h-16 w-full shrink-0 items-center justify-between border-b border-white/10 bg-background/95 px-4 shadow-lg shadow-black/10 backdrop-blur-xl sm:px-6 lg:px-8">
        <div className="flex min-w-0 items-center gap-3 sm:gap-4">
          <button
            type="button"
            onClick={() => setIsSidebarOpen((open) => !open)}
            aria-label={isSidebarOpen ? 'Close workspace navigation' : 'Open workspace navigation'}
            aria-expanded={isSidebarOpen}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-border-muted bg-surface-container text-text-muted transition hover:border-primary/40 hover:text-primary xl:hidden"
          >
            <span className="material-symbols-outlined">{isSidebarOpen ? 'close' : 'menu'}</span>
          </button>
          <button
            type="button"
            onClick={onHome}
            aria-label="Return to FixForge home"
            className="font-headline-md text-headline-md font-bold text-primary dark:text-primary tracking-tight"
          >
            FixForge AI
          </button>
          {/* System Mode Badge */}
          {streamState.isDemo ? (
            <span
              id="mode-badge"
              className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded text-[11px] font-black bg-amber-500/20 text-amber-300 border border-amber-500/50 tracking-widest uppercase"
              title="This session is running in offline simulated demo mode"
            >
              <span className="w-2 h-2 rounded-full bg-amber-400 animate-ping"></span>
              SIMULATED
            </span>
          ) : health ? (
            <span
              id="mode-badge"
              className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded text-[11px] font-black tracking-widest uppercase border ${
                health.overall_mode === 'LIVE'
                  ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/50'
                  : health.overall_mode === 'PARTIAL'
                  ? 'bg-amber-500/20 text-amber-300 border-amber-500/50'
                  : 'bg-rose-500/20 text-rose-300 border-rose-500/50'
              }`}
              title={`LLM: ${health.llm_mode} | Docker: ${health.docker_mode} | Sandbox Image: ${health.sandbox_image}`}
            >
              <span className={`w-2 h-2 rounded-full ${
                health.overall_mode === 'LIVE' ? 'bg-emerald-400' : health.overall_mode === 'PARTIAL' ? 'bg-amber-400' : 'bg-rose-400'
              }`}></span>
              {health.overall_mode}
            </span>
          ) : healthError ? (
            <span
              id="mode-badge"
              className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded text-[11px] font-black tracking-widest uppercase border bg-rose-500/20 text-rose-300 border-rose-500/50"
              title={healthError}
            >
              API OFFLINE
            </span>
          ) : (
            <span id="mode-badge" className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded text-[11px] font-black tracking-widest uppercase border bg-surface-container text-text-muted border-border-muted">
              CHECKING...
            </span>
          )}
          
          <select 
            className="hidden lg:block bg-surface-deep border border-border-muted text-on-surface font-body-sm text-body-sm px-3 py-1.5 focus:border-primary focus:outline-none transition-colors rounded-none"
            value={activeSession || ''}
            onChange={(e) => {
              if (e.target.value) {
                setActiveSession(e.target.value);
                setSessionId(e.target.value);
                toast.info('Opening selected session…');
              }
            }}
          >
            <option value="">Select Session / Demo...</option>
            {liveSessions.length > 0 && (
              <optgroup label="Live Backend Sessions">
                {liveSessions.map((s) => {
                  const repoLabel = s.repository?.replace('https://github.com/', '') || s.repository || 'Session';
                  return (
                    <option key={s.id} value={s.id}>
                      {repoLabel} (#{s.id.slice(0, 8)}) — {s.status.toUpperCase()}
                    </option>
                  );
                })}
              </optgroup>
            )}
            <optgroup label="Demo Scenarios (Offline)">
              {Object.values(mockScenarios).map(sc => (
                <option key={sc.id} value={sc.id}>{sc.title}</option>
              ))}
            </optgroup>
          </select>

          <form onSubmit={handleConnect} className="relative w-64 hidden xl:block">
            <span className="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-text-muted text-[18px]">search</span>
            <input 
              className="w-full bg-surface-deep border border-border-muted text-on-surface font-body-sm text-body-sm pl-9 pr-3 py-1.5 focus:border-primary focus:outline-none focus:ring-0 transition-colors rounded-none placeholder:text-text-muted" 
              placeholder="Enter Session UUID..." 
              type="text" 
              value={sessionId}
              onChange={(e) => setSessionId(e.target.value)}
            />
          </form>
        </div>

        <div className="flex shrink-0 items-center gap-2 sm:gap-3">
          <button
            onClick={() => {
              void refreshHealth();
              void refreshLiveSessions(true);
            }}
            title="Refresh backend health and sessions"
            aria-label="Refresh backend data"
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-transparent text-text-muted transition hover:border-border-muted hover:bg-surface-container hover:text-primary"
          >
            <span className="material-symbols-outlined">refresh</span>
          </button>
          <button 
            onClick={() => setIsNewRunModalOpen(true)}
            className="hidden md:flex items-center gap-2 rounded-lg border border-primary/40 bg-primary/10 px-4 py-2 font-label-caps text-label-caps text-primary transition hover:border-primary hover:bg-primary/15"
          >
            <span className="material-symbols-outlined text-[16px]">play_arrow</span>
            Run FixForge
          </button>
          <div className="flex items-center gap-1.5 border-l border-border-muted pl-2 text-text-muted sm:gap-2 sm:pl-3">
            <button aria-label="Notifications" className="relative flex h-9 w-9 items-center justify-center rounded-lg transition hover:bg-surface-container hover:text-primary">
              <span className="material-symbols-outlined">notifications</span>
              {streamState.activeNode && (
                <span className="absolute top-0 right-0 w-2 h-2 bg-primary rounded-full animate-pulse" />
              )}
            </button>
            <button aria-label="Settings" className="flex h-9 w-9 items-center justify-center rounded-lg transition hover:bg-surface-container hover:text-primary"><span className="material-symbols-outlined">settings</span></button>
            <div className="ml-1 flex h-9 w-9 cursor-pointer items-center justify-center overflow-hidden rounded-lg border border-border-muted bg-surface-container text-text-muted transition hover:border-primary/40 hover:text-primary" title="Operator Profile">
              <span className="material-symbols-outlined text-[18px]">account_circle</span>
            </div>
          </div>
        </div>
      </header>

      {/* Offline Demo Banner */}
      {streamState.isDemo && (
        <div className="bg-amber-500/10 border-b border-amber-500/40 text-amber-300 px-4 py-1.5 text-center font-code-sm text-xs flex justify-center items-center gap-3">
          <span className="px-1.5 py-0.5 rounded bg-amber-500 text-black font-black text-[10px] tracking-wider">
            SIMULATED
          </span>
          <span>Running in Offline Simulated Demo Mode (no live LLM/Docker calls).</span>
          <button onClick={streamState.replayDemo} className="ml-2 underline font-bold hover:text-white flex items-center gap-1 text-amber-200">
            <span className="material-symbols-outlined text-[14px]">play_circle</span> Replay Simulation
          </button>
        </div>
      )}

      <div className="flex flex-1 overflow-hidden relative">
        {/* SideNavBar */}
        {isSidebarOpen && (
          <button
            type="button"
            aria-label="Close workspace navigation"
            onClick={() => setIsSidebarOpen(false)}
            className="fixed inset-x-0 bottom-0 top-16 z-40 bg-black/60 backdrop-blur-sm xl:hidden"
          />
        )}
        <aside
          aria-label="Workspace sidebar"
          className={`fixed left-0 top-16 z-50 h-[calc(100vh-4rem)] w-64 shrink-0 flex-col border-r border-white/10 bg-surface-container-lowest/95 shadow-2xl shadow-black/30 backdrop-blur-xl transition-transform duration-300 xl:translate-x-0 ${
            isSidebarOpen ? 'flex translate-x-0' : 'hidden -translate-x-full xl:flex'
          }`}
        >
          <div className="p-6 border-b border-border-muted">
            <div className="mb-4 flex items-center justify-between xl:hidden">
              <span className="font-label-caps text-[10px] tracking-[0.16em] text-text-muted">WORKSPACE MENU</span>
              <button
                type="button"
                aria-label="Close workspace navigation"
                onClick={() => setIsSidebarOpen(false)}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-text-muted transition hover:bg-white/[0.06] hover:text-primary"
              >
                <span className="material-symbols-outlined text-[18px]">close</span>
              </button>
            </div>
            <div className="flex items-center gap-3 mb-4">
              <div className="w-10 h-10 bg-surface-deep border border-border-muted flex items-center justify-center shrink-0">
                <span className="material-symbols-outlined text-primary">dns</span>
              </div>
              <div>
                <div className="font-label-caps text-label-caps text-text-muted mb-1">SESSION ID</div>
                <div className="font-headline-md text-headline-md text-primary leading-tight truncate w-32" title={activeSession || 'None'}>
                  {activeSession ? activeSession.split('-')[0] + '...' : 'None'}
                </div>
              </div>
            </div>
            
            {streamState.isDemo ? (
              <button 
                onClick={streamState.replayDemo}
                className="w-full bg-primary text-background font-label-caps text-label-caps py-2 flex justify-center items-center gap-2 hover:bg-tertiary-fixed transition-colors"
              >
                <span className="material-symbols-outlined text-[14px]">play_arrow</span>
                Play Live Run
              </button>
            ) : (
              <button 
                onClick={() => setIsNewRunModalOpen(true)}
                className="w-full border border-border-muted text-primary font-label-caps text-label-caps py-2 flex justify-center items-center gap-2 hover:border-primary transition-colors"
              >
                <span className="material-symbols-outlined text-[14px]">play_arrow</span>
                New Run
              </button>
            )}
          </div>
          <nav aria-label="Workspace sections" className="flex flex-1 flex-col px-2 py-4">
            <button 
              onClick={() => { setSidebarTab('workstation'); setIsSidebarOpen(false); }}
              aria-current={sidebarTab === 'workstation' ? 'page' : undefined}
              className={`mb-1 flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left font-body-sm text-body-sm transition-all duration-150 ${
                sidebarTab === 'workstation'
                  ? 'bg-primary/10 text-primary font-semibold'
                  : 'text-text-muted hover:bg-white/[0.04] hover:text-primary'
              }`}
            >
              <span className="material-symbols-outlined">terminal</span> Workstation
            </button>
            <button 
              onClick={() => { setSidebarTab('executions'); setIsSidebarOpen(false); }}
              aria-current={sidebarTab === 'executions' ? 'page' : undefined}
              className={`mb-1 flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left font-body-sm text-body-sm transition-all duration-150 ${
                sidebarTab === 'executions'
                  ? 'bg-primary/10 text-primary font-semibold'
                  : 'text-text-muted hover:bg-white/[0.04] hover:text-primary'
              }`}
            >
              <span className="material-symbols-outlined" style={{fontVariationSettings: sidebarTab === 'executions' ? "'FILL' 1" : undefined}}>account_tree</span> Executions
            </button>
            <button 
              onClick={() => { setSidebarTab('telemetry'); setIsSidebarOpen(false); }}
              aria-current={sidebarTab === 'telemetry' ? 'page' : undefined}
              className={`mb-1 flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left font-body-sm text-body-sm transition-all duration-150 ${
                sidebarTab === 'telemetry'
                  ? 'bg-primary/10 text-primary font-semibold'
                  : 'text-text-muted hover:bg-white/[0.04] hover:text-primary'
              }`}
            >
              <span className="material-symbols-outlined">analytics</span> Telemetry
            </button>
            <button 
              onClick={() => { setSidebarTab('chromadb'); setIsSidebarOpen(false); }}
              aria-current={sidebarTab === 'chromadb' ? 'page' : undefined}
              className={`mb-1 flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left font-body-sm text-body-sm transition-all duration-150 ${
                sidebarTab === 'chromadb'
                  ? 'bg-primary/10 text-primary font-semibold'
                  : 'text-text-muted hover:bg-white/[0.04] hover:text-primary'
              }`}
            >
              <span className="material-symbols-outlined">database</span> ChromaDB Memory
            </button>
            <button 
              onClick={() => { setSidebarTab('chatbot'); setIsSidebarOpen(false); }}
              aria-current={sidebarTab === 'chatbot' ? 'page' : undefined}
              className={`mb-1 flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left font-body-sm text-body-sm transition-all duration-150 ${
                sidebarTab === 'chatbot'
                  ? 'bg-primary/10 text-primary font-semibold'
                  : 'text-text-muted hover:bg-white/[0.04] hover:text-primary'
              }`}
            >
              <span className="material-symbols-outlined" style={{fontVariationSettings: sidebarTab === 'chatbot' ? "'FILL' 1" : undefined}}>smart_toy</span> AI Chatbot
            </button>
          </nav>
        </aside>

        {/* Main Canvas */}
        <main className="relative h-full flex-1 overflow-y-auto bg-background p-4 sm:p-6 xl:ml-64 xl:p-8">
          <div className="mx-auto max-w-[1440px] space-y-6 pb-20 sm:space-y-8">
            {(healthError || sessionsError) && (
              <div role="alert" className="border border-rose-500/40 bg-rose-500/10 p-4 text-sm text-rose-200 flex flex-col md:flex-row md:items-center justify-between gap-3">
                <span>{healthError || sessionsError}</span>
                <button
                  onClick={() => {
                    void refreshHealth();
                    void refreshLiveSessions(true);
                  }}
                  className="border border-rose-400/50 px-3 py-1.5 hover:bg-rose-500/20"
                >
                  Retry API connection
                </button>
              </div>
            )}
            {activeSession && (sessionError || isSessionLoading) && (
              <div
                role={sessionError ? 'alert' : 'status'}
                className={`border p-3 text-sm ${sessionError ? 'border-rose-500/40 bg-rose-500/10 text-rose-200' : 'border-border-muted bg-surface-deep text-text-muted'}`}
              >
                {sessionError || 'Loading session details…'}
              </div>
            )}

            {sidebarTab === 'chatbot' && (
              <ChatbotView
                activeSession={activeSession}
                sessionDetails={sessionDetails}
                currentScenario={currentScenario}
                liveSessions={liveSessions}
                onSelectSession={(id) => {
                  setActiveSession(id);
                  setSessionId(id);
                }}
                mode="full"
              />
            )}

            {sidebarTab === 'workstation' && (
              <WorkstationView
                activeSession={activeSession}
                sessionDetails={sessionDetails}
                streamState={streamState}
                onTriggerRun={() => setIsNewRunModalOpen(true)}
              />
            )}

            {sidebarTab === 'telemetry' && (
              <TelemetryView
                sessionDetails={sessionDetails}
                streamState={streamState}
                health={health}
              />
            )}

            {sidebarTab === 'chromadb' && (
              <ChromaDBView
                onInjectHeuristic={(heuristic) => {
                  setRetryGuidance(`Consider historical fix pattern: ${heuristic}`);
                  if (activeSession && !streamState.isDemo) {
                    setIsRetryModalOpen(true);
                    toast.success('Historical pattern added as retry guidance.');
                  } else {
                    toast.info('Select a live session to use this as retry guidance.');
                  }
                }}
              />
            )}

            {sidebarTab === 'executions' && (
              <>
            {/* Header Section */}
            <div className="space-y-3">
              <div className="flex items-center gap-2 font-label-caps text-[10px] tracking-[0.16em] text-text-muted">
                <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-primary/15 bg-primary/[0.07] text-primary">
                  <span className="material-symbols-outlined text-[15px]">smart_toy</span>
                </span>
                FIXFORGE REPAIR WORKSPACE
              </div>
              <h1 className="flex items-center gap-3 text-3xl font-semibold tracking-tight text-primary sm:text-4xl">
                {currentScenario ? currentScenario.title : activeSession ? `Execution Trace` : 'Awaiting Session'} 
                {!currentScenario && activeSession && (
                  <span className="rounded-lg border border-white/10 bg-white/[0.03] px-2 py-1 font-mono text-base font-normal text-text-muted sm:text-lg">
                    #{activeSession.split('-')[0]}
                  </span>
                )}
                
                {streamState.activeNode && !streamState.isComplete && (
                  <span className="relative flex h-3 w-3 ml-2">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-primary opacity-75"></span>
                    <span className="relative inline-flex rounded-full h-3 w-3 bg-primary"></span>
                  </span>
                )}
              </h1>
              {activeSession && (
                <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-text-muted">
                  <span className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 ${
                    streamState.connectionStatus === 'error'
                      ? 'border-rose-400/20 bg-rose-400/[0.06] text-rose-200'
                      : streamState.connectionStatus === 'reconnecting'
                        ? 'border-amber-400/20 bg-amber-400/[0.06] text-amber-200'
                        : 'border-white/10 bg-white/[0.03]'
                  }`}>
                    <span className="material-symbols-outlined text-[14px]">commit</span>
                    {streamState.isComplete
                      ? `Execution ${sessionDetails?.status || 'Completed'}`
                      : streamState.connectionStatus === 'reconnecting'
                        ? 'Reconnecting'
                        : streamState.connectionStatus === 'error'
                          ? 'Stream unavailable'
                          : 'In Progress'}
                  </span>
                  <span className="rounded-full border border-white/10 bg-white/[0.03] px-3 py-1">
                    {streamState.isDemo ? 'Simulated playback' : 'Live API session'}
                  </span>
                  {health && (
                    <span className="rounded-full border border-white/10 bg-white/[0.03] px-3 py-1 font-mono uppercase">
                      LLM <b className={health.llm_mode === 'live' ? 'text-emerald-400' : 'text-amber-400'}>{health.llm_mode}</b>
                      <span className="mx-1.5 text-white/20">/</span>
                      Docker <b className={health.docker_mode === 'live' ? 'text-emerald-400' : 'text-rose-400'}>{health.docker_mode}</b>
                    </span>
                  )}
                </div>
              )}
            </div>

            {!activeSession && (
              <div className="space-y-5">
                <section className="relative overflow-hidden rounded-3xl border border-white/10 bg-gradient-to-br from-surface-deep via-[#1c1725] to-[#151923] p-6 shadow-2xl shadow-black/20 sm:p-9">
                  <div className="pointer-events-none absolute -right-20 -top-24 h-72 w-72 rounded-full bg-primary/10 blur-3xl" />
                  <div className="relative grid gap-8 xl:grid-cols-[minmax(0,1fr)_280px] xl:items-center">
                    <div className="max-w-2xl">
                      <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-emerald-300/15 bg-emerald-300/[0.06] px-3 py-1.5 font-label-caps text-[10px] tracking-wider text-emerald-200">
                        <span className={`h-1.5 w-1.5 rounded-full ${health?.status === 'healthy' ? 'bg-emerald-300' : healthError ? 'bg-rose-300' : 'bg-amber-300 animate-pulse'}`} />
                        {health?.status === 'healthy' ? 'WORKSPACE READY' : healthError ? 'BACKEND UNAVAILABLE' : 'CONNECTING TO WORKSPACE'}
                      </div>
                      <h2 className="text-3xl font-semibold leading-tight tracking-tight text-white sm:text-4xl">
                        Turn a failure into a focused repair.
                      </h2>
                      <p className="mt-4 max-w-xl text-sm leading-6 text-white/55 sm:text-base">
                        Start an analysis or pick up an existing session. Follow the diagnosis, inspect the patch, and review the available verification before taking action.
                      </p>

                      <div className="mt-7 flex flex-col gap-3 sm:flex-row">
                        <button
                          onClick={() => setIsNewRunModalOpen(true)}
                          className="inline-flex items-center justify-center gap-2 rounded-xl bg-primary px-5 py-3 text-sm font-bold text-background shadow-lg shadow-primary/10 transition hover:-translate-y-0.5 hover:bg-tertiary-fixed"
                        >
                          <span className="material-symbols-outlined text-[18px]">rocket_launch</span>
                          Start new analysis
                        </button>
                        <label className="flex min-w-0 flex-1 items-center gap-3 rounded-xl border border-white/10 bg-black/20 px-3 py-1.5 focus-within:border-primary/50 sm:max-w-sm">
                          <span className="material-symbols-outlined text-text-muted">folder_open</span>
                          <select
                            aria-label="Open a session or demo"
                            value=""
                            onChange={(e) => {
                              const selected = e.target.value;
                              if (!selected) return;
                              setActiveSession(selected);
                              setSessionId(selected);
                              toast.info(mockScenarios[selected] ? 'Opening demo scenario…' : 'Opening selected session…');
                            }}
                            className="min-w-0 flex-1 bg-transparent py-2 text-sm text-on-surface outline-none"
                          >
                            <option value="" disabled>Open session or demo…</option>
                            {liveSessions.length > 0 && (
                              <optgroup label="Live backend sessions">
                                {liveSessions.map((session) => {
                                  const repoLabel = session.repository?.replace('https://github.com/', '') || session.repository || 'Session';
                                  return (
                                    <option key={session.id} value={session.id}>
                                      {repoLabel} (#{session.id.slice(0, 8)})
                                    </option>
                                  );
                                })}
                              </optgroup>
                            )}
                            <optgroup label="Offline demo scenarios">
                              {Object.values(mockScenarios).map((scenario) => (
                                <option key={scenario.id} value={scenario.id}>{scenario.title}</option>
                              ))}
                            </optgroup>
                          </select>
                        </label>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3 xl:grid-cols-1">
                      <div className="rounded-2xl border border-white/[0.08] bg-black/20 p-4">
                        <div className="flex items-center justify-between text-xs text-white/45">
                          <span>LIVE SESSIONS</span>
                          <span className="material-symbols-outlined text-[16px]">history</span>
                        </div>
                        <div className="mt-3 text-3xl font-semibold tracking-tight text-white">{liveSessions.length}</div>
                        <p className="mt-1 text-xs text-white/40">Available from the backend</p>
                      </div>
                      <div className="rounded-2xl border border-white/[0.08] bg-black/20 p-4">
                        <div className="flex items-center justify-between text-xs text-white/45">
                          <span>SYSTEM MODE</span>
                          <span className="material-symbols-outlined text-[16px]">monitor_heart</span>
                        </div>
                        <div className="mt-3 text-xl font-semibold text-primary">{health?.overall_mode || (healthError ? 'Offline' : 'Checking')}</div>
                        <p className="mt-1 truncate text-xs text-white/40" title={health?.details?.llm?.detail || healthError || ''}>
                          {health ? `LLM ${health.llm_mode} · Docker ${health.docker_mode}` : healthError || 'Checking service health'}
                        </p>
                      </div>
                    </div>
                  </div>
                </section>

                <section className="grid gap-3 md:grid-cols-3">
                  {[
                    ['account_tree', 'Follow the pipeline', 'See each agent stage and its current status.'],
                    ['difference', 'Review the evidence', 'Inspect the patch, diagnosis, logs, and attempt history.'],
                    ['psychology', 'Guide the next pass', 'Request a retry with focused human guidance.'],
                  ].map(([icon, title, description]) => (
                    <div key={title} className="flex gap-3 rounded-2xl border border-white/[0.07] bg-surface-deep/70 p-4">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/[0.08] text-primary">
                        <span className="material-symbols-outlined text-[18px]">{icon}</span>
                      </span>
                      <div>
                        <h3 className="text-sm font-semibold text-white">{title}</h3>
                        <p className="mt-1 text-xs leading-5 text-white/45">{description}</p>
                      </div>
                    </div>
                  ))}
                </section>
              </div>
            )}

            {activeSession && (
              <>
                {/* Verdict Banner */}
                {streamState.isComplete && (
                  <div className="group relative flex flex-col justify-between overflow-hidden rounded-2xl border border-white/10 bg-gradient-to-r from-surface-deep to-[#1d1927] p-5 sm:p-6 md:flex-row md:items-center">
                    <div className="absolute inset-0 bg-gradient-to-r from-background to-transparent opacity-50 pointer-events-none"></div>
                    <div className="relative z-10 flex items-start md:items-center gap-4">
                      {streamState.verdict === 'unverified' ? (
                        <>
                          <div className="w-12 h-12 flex items-center justify-center border border-amber-500/50 bg-amber-500/10 text-amber-400">
                            <span className="material-symbols-outlined text-[28px]" style={{fontVariationSettings: "'FILL' 1"}}>
                              warning
                            </span>
                          </div>
                          <div>
                            <div className="font-headline-md text-headline-md font-bold text-amber-400">
                              STATUS: UNVERIFIED • {health?.docker_mode === 'live' ? 'SANDBOX VERIFICATION INCOMPLETE' : 'DOCKER SANDBOX UNAVAILABLE'}
                            </div>
                            <div className="font-body-sm text-body-sm text-text-muted mt-1">
                              {health?.docker_mode === 'live'
                                ? 'Sandbox execution could not verify the fix candidate. Fix candidate generated but unverified.'
                                : 'Verification was skipped because the Docker daemon is unreachable. Fix candidate generated but unverified.'}
                            </div>
                          </div>
                        </>
                      ) : streamState.verdict === 'passed' || (streamState.finalDiff && streamState.verdict !== 'failed') ? (
                        <>
                          <div className="w-12 h-12 flex items-center justify-center border border-primary bg-primary/10">
                            <span className="material-symbols-outlined text-[28px] text-primary" style={{fontVariationSettings: "'FILL' 1"}}>
                              check_circle
                            </span>
                          </div>
                          <div>
                            <div className="font-headline-md text-headline-md font-bold text-primary">
                              FIX VERIFIED • READY FOR APPROVAL
                            </div>
                            <div className="font-body-sm text-body-sm text-text-muted mt-1">
                              All sandbox constraints satisfied. Patch ready to be merged.
                            </div>
                          </div>
                        </>
                      ) : (
                        <>
                          <div className="w-12 h-12 flex items-center justify-center border border-error bg-error/10">
                            <span className="material-symbols-outlined text-[28px] text-error" style={{fontVariationSettings: "'FILL' 1"}}>
                              error
                            </span>
                          </div>
                          <div>
                            <div className="font-headline-md text-headline-md font-bold text-error">
                              FIX FAILED • VERIFICATION UNSUCCESSFUL
                            </div>
                            <div className="font-body-sm text-body-sm text-text-muted mt-1">
                              The agent was unable to find a valid patch within the retry limits.
                            </div>
                          </div>
                        </>
                      )}
                    </div>
                    <div className="relative z-10 flex items-center gap-6 mt-6 md:mt-0 font-code-sm text-code-sm border-t md:border-t-0 md:border-l border-border-muted pt-4 md:pt-0 md:pl-6">
                      <div>
                        <div className="text-text-muted mb-1">ATTEMPTS</div>
                        <div className="text-primary text-[16px]">0{streamState.retryIteration + 1}</div>
                      </div>
                      {streamState.confidenceScore !== null && (
                        <div>
                          <div className="text-text-muted mb-1">CONFIDENCE</div>
                          <div className="text-primary text-[16px]">{(streamState.confidenceScore * 100).toFixed(0)}%</div>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* Agent Flow Timeline */}
                <div className="rounded-2xl border border-white/10 bg-surface-deep p-4 sm:p-5">
                  <div className="mb-4 flex items-center justify-between">
                    <div className="font-label-caps text-label-caps text-text-muted">EXECUTION PIPELINE</div>
                    <span className="text-[10px] font-mono uppercase tracking-wider text-white/30">Select a stage for details</span>
                  </div>
                  <div className="flex flex-col md:flex-row justify-between relative">
                    <div className="hidden md:block absolute top-1/2 left-4 right-4 h-px bg-border-muted -translate-y-1/2 z-0"></div>
                    <div className="flex items-center gap-8 w-full justify-between z-10 relative overflow-x-auto pb-2 md:pb-0 hide-scrollbar">
                      {pipelineOrder.map((agentName, idx) => {
                        const node = streamState.nodes[agentName];
                        const isCompleted = node?.status === 'completed';
                        const isRunning = streamState.activeNode === agentName;
                        const isFailed = node?.status === 'failed';
                        const isUnverified = node?.status === 'unverified';
                        
                        let bgClass = 'bg-surface-container border border-border-muted text-text-muted hover:border-primary cursor-pointer transition-colors';
                        if (isCompleted) bgClass = 'bg-primary text-background shadow-[0_0_10px_rgba(208,188,255,0.28)] cursor-pointer';
                        if (isRunning) bgClass = 'bg-primary border border-primary text-background animate-pulse cursor-pointer';
                        if (isFailed) bgClass = 'bg-error text-background cursor-pointer';
                        if (isUnverified) bgClass = 'bg-amber-500 text-background cursor-pointer';

                        return (
                          <div key={agentName} className="flex flex-col items-center gap-2 min-w-[60px]" onClick={() => setActiveAgentNode(agentName)}>
                            <div className={`flex h-5 w-5 items-center justify-center rounded-full ${bgClass}`} title={`Inspect ${agentName} telemetry`}>
                              {isCompleted ? <span className="material-symbols-outlined text-[12px] font-bold">check</span> :
                              isFailed ? <span className="material-symbols-outlined text-[12px] font-bold">close</span> :
                              isUnverified ? <span className="material-symbols-outlined text-[12px] font-bold">warning</span> : null}
                            </div>
                            <div className={`font-label-caps text-label-caps text-center whitespace-nowrap ${isCompleted || isRunning ? 'text-primary' : isUnverified ? 'text-amber-400' : 'text-text-muted'}`}>
                              0{idx + 1} {agentName.replace('_', ' ').toUpperCase()}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* Main Grid */}
                <div className="grid grid-cols-1 lg:grid-cols-10 gap-6">
                  {/* Left Panel (60%) */}
                  <div className="flex flex-col gap-0 overflow-hidden rounded-2xl border border-white/10 bg-surface-deep lg:col-span-6">
                    {/* Tabs */}
                    <div className="flex items-center overflow-x-auto border-b border-white/10 bg-background hide-scrollbar">
                      <button 
                        onClick={() => setActiveTab('diff')}
                        className={`flex items-center gap-2 whitespace-nowrap border-b-2 px-4 py-3 font-code-sm text-code-sm transition-colors sm:px-5 ${activeTab === 'diff' ? 'border-primary bg-surface-deep text-primary' : 'border-transparent text-text-muted hover:text-primary'}`}
                      >
                        <span className="material-symbols-outlined text-[16px]">difference</span> Patch Diff
                      </button>
                      <button 
                        onClick={() => setActiveTab('diagnosis')}
                        className={`flex items-center gap-2 whitespace-nowrap border-b-2 border-l border-l-white/[0.07] px-4 py-3 font-code-sm text-code-sm transition-colors sm:px-5 ${activeTab === 'diagnosis' ? 'border-b-primary bg-surface-deep text-primary' : 'border-b-transparent text-text-muted hover:text-primary'}`}
                      >
                        <span className="material-symbols-outlined text-[16px]">bug_report</span> RCA Diagnosis
                      </button>
                      <button 
                        onClick={() => setActiveTab('logs')}
                        className={`flex items-center gap-2 whitespace-nowrap border-b-2 border-l border-l-white/[0.07] px-4 py-3 font-code-sm text-code-sm transition-colors sm:px-5 ${activeTab === 'logs' ? 'border-b-primary bg-surface-deep text-primary' : 'border-b-transparent text-text-muted hover:text-primary'}`}
                      >
                        <span className="material-symbols-outlined text-[16px]">terminal</span> Sandbox Logs
                      </button>
                      <button 
                        onClick={() => setActiveTab('history')}
                        className={`flex items-center gap-2 whitespace-nowrap border-b-2 border-l border-l-white/[0.07] px-4 py-3 font-code-sm text-code-sm transition-colors sm:px-5 ${activeTab === 'history' ? 'border-b-primary bg-surface-deep text-primary' : 'border-b-transparent text-text-muted hover:text-primary'}`}
                      >
                        <span className="material-symbols-outlined text-[16px]">history</span> Iteration History
                      </button>
                    </div>
                    
                    {/* Tab Content */}
                    <div className="flex flex-col h-[550px]">
                      {activeTab === 'diff' && (
                        <DiffViewer
                          diff={streamState.finalDiff || (streamState.chunks ? streamState.chunks : (sessionDetails?.patch_diff || null))}
                          isStreaming={streamState.isStreaming || (!!streamState.activeNode && streamState.activeNode === 'fixer' && !streamState.finalDiff)}
                          viewMode={diffViewMode}
                          onCopy={copyDiff}
                          onDownload={downloadPatch}
                          onViewModeChange={setDiffViewMode}
                        />
                      )}

                      {activeTab === 'diagnosis' && (
                        <div className="flex-1 bg-surface-deep p-6 overflow-y-auto flex flex-col gap-4">
                          <div className="rounded-xl border border-white/[0.08] bg-background/70 p-4">
                            <h3 className="font-bold text-primary mb-2 flex items-center gap-2">
                              <span className="material-symbols-outlined text-error">warning</span> Failure Mechanism & Root Cause
                            </h3>
                            <p className="text-text-muted font-code-sm leading-relaxed whitespace-pre-wrap">
                              {sessionDetails?.diagnosis?.diff_trees?.root_cause ||
                               sessionDetails?.diagnosis?.ast_context?.error ||
                               sessionDetails?.diagnosis?.failure_classification ||
                               (currentScenario ? currentScenario.bug : 'Awaiting diagnosis...')}
                            </p>
                          </div>
                          {sessionDetails?.diagnosis?.diff_trees?.plan && (
                            <div className="rounded-xl border border-white/[0.08] bg-background/70 p-4">
                              <h3 className="font-bold text-primary mb-2 flex items-center gap-2">
                                <span className="material-symbols-outlined text-sky-400">psychology</span> Investigation & Action Plan
                              </h3>
                              <p className="text-text-muted font-code-sm leading-relaxed whitespace-pre-wrap">
                                {sessionDetails.diagnosis.diff_trees.plan}
                              </p>
                            </div>
                          )}
                          <div className="rounded-xl border border-white/[0.08] bg-background/70 p-4">
                            <h3 className="font-bold text-primary mb-2 flex items-center gap-2">
                              <span className="material-symbols-outlined text-primary">account_tree</span> Scoped Source Files & Blast Radius
                            </h3>
                            {sessionDetails?.diagnosis?.ast_context?.source_files_read?.length ? (
                              <ul className="text-text-muted font-code-sm ml-4 list-disc space-y-1">
                                {sessionDetails.diagnosis.ast_context.source_files_read.map((file: string, idx: number) => (
                                  <li key={idx} className="text-primary font-mono text-xs">{file}</li>
                                ))}
                              </ul>
                            ) : (
                              <p className="text-text-muted font-code-sm text-xs italic">
                                {sessionDetails?.diagnosis?.ast_context?.error ||
                                 (currentScenario ? '__init__.py (Caller), core.py (Dependency)' : 'No target source files localized.')}
                              </p>
                            )}
                          </div>
                        </div>
                      )}

                      {activeTab === 'logs' && (
                        <div className="flex-1 flex flex-col bg-[#050508]">
                           <div className="bg-surface-container-lowest border-b border-border-muted px-4 py-2 flex justify-between items-center text-text-muted shrink-0">
                            <div className="flex items-center gap-2">
                              <span className="material-symbols-outlined text-[14px]">terminal</span> Pytest Sandbox
                            </div>
                            <div className="flex gap-3 items-center">
                              <label className="flex items-center gap-1 text-xs cursor-pointer hover:text-primary">
                                <input type="checkbox" checked={isAutoScrollEnabled} onChange={(e) => setIsAutoScrollEnabled(e.target.checked)} className="accent-primary" />
                                Auto-scroll
                              </label>
                              <button onClick={() => toast("Re-running sandbox suite...", {id: 'rerun'})} title="Re-run Sandbox" className="hover:text-primary"><span className="material-symbols-outlined text-[14px]">replay</span></button>
                              <button onClick={copyLogs} title="Copy Logs" className="hover:text-primary"><span className="material-symbols-outlined text-[14px]">content_copy</span></button>
                            </div>
                          </div>
                          <div className="p-4 overflow-y-auto font-code-sm text-code-sm text-[#a0aec0] flex-1">
                            {streamState.logs.length === 0 ? (
                               <div className="opacity-50 italic">Waiting for sandbox execution logs...</div>
                            ) : (
                              streamState.logs.map((log, i) => (
                                <div key={i} className="break-all whitespace-pre-wrap mb-1">
                                  <span className="text-text-muted">[{new Date().toLocaleTimeString()}]</span> {log}
                                </div>
                              ))
                            )}
                            {streamState.chunks && <span className="text-primary">{streamState.chunks}</span>}
                            <div ref={logsEndRef} />
                          </div>
                        </div>
                      )}

                      {activeTab === 'history' && (
                        <div className="flex-1 flex flex-col bg-surface-deep">
                          <div className="flex border-b border-border-muted">
                            {Array.from({ length: historyTabCount }, (_, i) => (
                              <button 
                                key={i}
                                onClick={() => setActiveAttemptTab(i)}
                                className={`px-4 py-2 font-code-sm text-code-sm border-r border-border-muted ${activeAttemptTab === i ? 'bg-primary text-background font-bold' : 'text-text-muted hover:text-primary transition-colors'}`}
                              >
                                Attempt #{i + 1}
                              </button>
                            ))}
                          </div>
                          <div className="p-6 text-text-muted font-code-sm">
                            {sessionAttempts[activeAttemptTab] ? (
                              <div className="space-y-3">
                                <div className="text-primary">
                                  Status: {sessionAttempts[activeAttemptTab].status}
                                  {sessionAttempts[activeAttemptTab].latency_sec > 0 &&
                                    ` · ${(sessionAttempts[activeAttemptTab].latency_sec * 1000).toFixed(0)} ms`}
                                </div>
                                {sessionAttempts[activeAttemptTab].test_logs && (
                                  <pre className="whitespace-pre-wrap break-words border border-border-muted bg-background p-3 text-xs">
                                    {sessionAttempts[activeAttemptTab].test_logs}
                                  </pre>
                                )}
                                {sessionAttempts[activeAttemptTab].patch_diff && (
                                  <pre className="whitespace-pre overflow-auto border border-border-muted bg-background p-3 text-xs">
                                    {sessionAttempts[activeAttemptTab].patch_diff}
                                  </pre>
                                )}
                              </div>
                            ) : activeAttemptTab === streamState.retryIteration ? (
                              <p>{streamState.retryMessage || 'Current attempt is in progress.'}</p>
                            ) : (
                              <p>Attempt data has not been persisted by the backend yet.</p>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Right Panel (40%) */}
                  <div className="lg:col-span-4 flex flex-col gap-6">
                    {/* Confidence Card */}
                    <div className="grid gap-3">
                      <div className="group relative flex cursor-help flex-col items-center justify-center rounded-2xl border border-white/10 bg-surface-deep p-6">
                        <div className="font-label-caps text-label-caps text-text-muted mb-2 tracking-widest">OVERALL CONFIDENCE</div>
                        <div className="font-headline-lg text-[64px] leading-none text-primary font-bold tracking-tighter">
                          {streamState.confidenceScore !== null ? (streamState.confidenceScore * 100).toFixed(0) : '--'}
                          <span className="text-[32px] text-text-muted">%</span>
                        </div>
                        <div className="absolute left-1/2 top-[70%] z-50 hidden w-64 -translate-x-1/2 rounded-lg border border-border-muted bg-surface-container p-3 text-xs text-text-muted shadow-lg group-hover:block">
                          Confidence reported by the backend from its available verification signals.
                        </div>
                      </div>
                      <div className="space-y-5 rounded-2xl border border-white/10 bg-surface-deep p-5">
                        <div className="relative group/bar cursor-help">
                          <div className="flex justify-between font-label-caps text-label-caps text-text-muted mb-2">
                            <span>TEST PASS (SANDBOX)</span>
                            <span className="text-primary">
                              {streamState.verdict === 'passed' || sessionDetails?.status === 'completed'
                                ? 'Passed'
                                : streamState.verdict === 'failed' || sessionDetails?.status === 'failed'
                                  ? 'Failed'
                                  : streamState.verdict === 'unverified' || sessionDetails?.status === 'unverified'
                                    ? 'Unverified'
                                    : 'Pending'}
                            </span>
                          </div>
                          <div className="flex gap-1">
                            {[...Array(10)].map((_, i) => (
                              <div
                                key={i}
                                className={`h-2 flex-1 ${
                                  streamState.verdict === 'passed' || sessionDetails?.status === 'completed'
                                    ? 'bg-primary'
                                    : streamState.verdict === 'failed' || sessionDetails?.status === 'failed'
                                      ? 'bg-error'
                                      : 'border border-border-muted'
                                }`}
                              />
                            ))}
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Action Center */}
                    <div className="flex flex-col gap-3 rounded-2xl border border-white/10 bg-surface-deep p-5">
                      <button 
                        onClick={handleApprove}
                        disabled={!streamState.isComplete || !streamState.finalDiff || isSessionActionPending}
                        className={`w-full rounded-xl font-headline-md text-body-md font-bold py-4 flex items-center justify-center gap-2 transition-colors
                                ${(!streamState.isComplete || !streamState.finalDiff || isSessionActionPending)
                            ? 'bg-surface-container text-text-muted cursor-not-allowed border border-border-muted' 
                            : 'bg-primary text-background hover:bg-tertiary-fixed'}`}
                      >
                        <span className="material-symbols-outlined">merge_type</span>
                        Approve Fix
                      </button>
                      <button 
                        onClick={() => setIsRetryModalOpen(true)}
                        disabled={!activeSession || isSessionActionPending}
                        className={`w-full rounded-xl border border-border-muted font-body-md font-bold py-4 flex items-center justify-center gap-2 transition-colors
                                ${!activeSession || isSessionActionPending ? 'text-text-muted opacity-50 cursor-not-allowed' : 'text-primary hover:bg-surface-container'}`}
                      >
                        <span className="material-symbols-outlined">refresh</span>
                        Request HITL Retry
                      </button>
                      <button 
                        onClick={handleDismiss}
                        disabled={!activeSession || isSessionActionPending}
                        className="w-full text-error font-body-md py-2 hover:bg-error/10 transition-colors disabled:opacity-50"
                      >
                        Dismiss / Reject
                      </button>
                      
                      {streamState.retryIteration > 0 && (
                        <div className="mt-4 pt-4 border-t border-border-muted flex flex-col font-code-sm text-code-sm text-warning-gray">
                           <span className="text-error">Retry Triggered: {streamState.retryIteration}/3</span>
                           <span>{streamState.retryMessage}</span>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </>
            )}
            </>
            )}
          </div>
        </main>
      </div>

      {/* MODALS & DRAWERS */}

      {/* 1. New Run Modal */}
      {isNewRunModalOpen && (
        <div className="fixed inset-0 bg-background/80 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-surface-deep border border-border-muted w-full max-w-lg p-6">
            <h2 className="font-headline-md text-primary mb-4 flex items-center gap-2">
              <span className="material-symbols-outlined">rocket_launch</span> Trigger New Analysis
            </h2>
            <form onSubmit={handleNewRun}>
              <div className="mb-4">
                <label className="block font-label-caps text-text-muted mb-2">TARGET GITHUB REPOSITORY OR ISSUE</label>
                <input 
                  type="text" 
                  autoFocus
                  required
                  value={newRunUrl}
                  onChange={(e) => setNewRunUrl(e.target.value)}
                  placeholder="https://github.com/pallets/flask or pallets/flask#5012"
                  className="w-full bg-surface-container border border-border-muted text-on-surface p-3 font-code-sm focus:border-primary focus:outline-none mb-2"
                />
                <div className="flex flex-wrap items-center gap-2 text-xs mt-2">
                  <span className="text-text-muted font-label-caps text-[10px]">PRESETS:</span>
                  <button 
                    type="button" 
                    onClick={() => setNewRunUrl("https://github.com/jkoppel/QuixBugs#breadth_first_search")}
                    className="border border-border-muted px-2 py-1 text-text-muted hover:text-primary hover:border-primary font-code-sm transition-colors"
                  >
                    QuixBugs (BFS)
                  </button>
                  <button 
                    type="button" 
                    onClick={() => setNewRunUrl("https://github.com/jkoppel/QuixBugs#bitcount")}
                    className="border border-border-muted px-2 py-1 text-text-muted hover:text-primary hover:border-primary font-code-sm transition-colors"
                  >
                    QuixBugs (bitcount)
                  </button>
                  <button 
                    type="button" 
                    onClick={() => setNewRunUrl("https://github.com/pallets/flask/pull/5012")}
                    className="border border-border-muted px-2 py-1 text-text-muted hover:text-primary hover:border-primary font-code-sm transition-colors"
                  >
                    pallets/flask#5012
                  </button>
                  <button 
                    type="button" 
                    onClick={() => setNewRunUrl("https://github.com/pallets/flask")}
                    className="border border-border-muted px-2 py-1 text-text-muted hover:text-primary hover:border-primary font-code-sm transition-colors"
                  >
                    pallets/flask
                  </button>
                </div>

              </div>
              <div className="flex justify-end gap-4 mt-6">
                <button type="button" onClick={() => setIsNewRunModalOpen(false)} className="px-4 py-2 text-text-muted hover:text-primary">Cancel</button>
                <button type="submit" disabled={isStartingRun} className="bg-primary text-background px-6 py-2 font-bold hover:bg-tertiary-fixed disabled:opacity-50">
                  {isStartingRun ? 'Starting…' : 'Execute Run'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 2. HITL Retry Modal */}
      {isRetryModalOpen && (
        <div className="fixed inset-0 bg-background/80 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-surface-deep border border-border-muted w-full max-w-lg p-6">
            <h2 className="font-headline-md text-primary mb-4 flex items-center gap-2">
              <span className="material-symbols-outlined">psychology</span> Human-in-the-Loop Guidance
            </h2>
            <div className="mb-4">
              <label className="block font-label-caps text-text-muted mb-2">GUIDANCE FOR AGENT</label>
              <textarea 
                rows={4}
                autoFocus
                value={retryGuidance}
                onChange={(e) => setRetryGuidance(e.target.value)}
                placeholder="e.g., Do not modify the public signature of pop(). Use asyncio.run() instead."
                className="w-full bg-surface-container border border-border-muted text-on-surface p-3 font-code-sm focus:border-primary focus:outline-none resize-none"
              />
            </div>
            <div className="flex justify-end gap-4 mt-6">
              <button onClick={() => setIsRetryModalOpen(false)} className="px-4 py-2 text-text-muted hover:text-primary">Cancel</button>
              <button
                onClick={handleRequestRetry}
                disabled={isSessionActionPending}
                className="bg-primary text-background px-6 py-2 font-bold hover:bg-tertiary-fixed disabled:opacity-50"
              >
                {isSessionActionPending ? 'Starting…' : 'Submit & Restart Loop'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 3. Agent Inspection Drawer */}
      {activeAgentNode && (
        <div className="fixed inset-y-0 right-0 w-96 bg-surface-deep border-l border-border-muted z-50 shadow-2xl flex flex-col animate-in slide-in-from-right">
          <div className="p-4 border-b border-border-muted flex justify-between items-center bg-background">
            <h2 className="font-headline-md text-primary capitalize flex items-center gap-2">
              <span className="material-symbols-outlined">memory</span> {activeAgentNode.replace('_', ' ')}
            </h2>
            <button onClick={() => setActiveAgentNode(null)} className="text-text-muted hover:text-primary"><span className="material-symbols-outlined">close</span></button>
          </div>
          <div className="p-4 overflow-y-auto flex-1 font-code-sm text-xs">
            <div className="mb-4">
              <div className="text-text-muted mb-1 font-label-caps">STATUS</div>
              <div className="text-primary">{streamState.nodes[activeAgentNode]?.status?.toUpperCase() || 'PENDING'}</div>
            </div>
            <div className="mb-4">
              <div className="text-text-muted mb-1 font-label-caps">EXECUTION LATENCY</div>
              <div className="text-primary">{streamState.nodes[activeAgentNode]?.latency ? `${streamState.nodes[activeAgentNode]?.latency}ms` : '--'}</div>
            </div>
            <div className="mb-4">
              <div className="text-text-muted mb-1 font-label-caps">PAYLOAD (JSON)</div>
              <pre className="bg-[#0c0c0c] p-2 border border-border-muted overflow-x-auto text-text-muted">
                {JSON.stringify(streamState.nodes[activeAgentNode]?.output || { state: 'waiting' }, null, 2)}
              </pre>
            </div>
            <div className="mb-4">
              <div className="text-text-muted mb-1 font-label-caps">SYSTEM PROMPT HINT</div>
              <p className="text-text-muted italic border-l-2 border-border-muted pl-2">System instruction configuration for {activeAgentNode} loaded from memory.</p>
            </div>
          </div>
        </div>
      )}

      {/* 4. Historical Fix Memory Drawer */}
      {isHistoricalFixDrawerOpen && (
        <div className="fixed inset-y-0 right-0 w-full md:w-1/2 lg:w-1/3 bg-surface-deep border-l border-border-muted z-50 shadow-2xl flex flex-col animate-in slide-in-from-right">
          <div className="p-4 border-b border-border-muted flex justify-between items-center bg-background">
            <h2 className="font-headline-md text-primary flex items-center gap-2">
              <span className="material-symbols-outlined">database</span> ChromaDB Recall
            </h2>
            <button onClick={() => setIsHistoricalFixDrawerOpen(false)} className="text-text-muted hover:text-primary"><span className="material-symbols-outlined">close</span></button>
          </div>
          <div className="p-6 overflow-y-auto flex-1 font-code-sm">
            {currentScenario ? (
              <div className="border border-border-muted bg-surface-container p-4 mb-4">
                <div className="flex justify-between items-start mb-2">
                  <div className="font-bold text-primary">Matched {currentScenario.historicalMatch.id}</div>
                  <div className="text-primary border border-primary px-2 text-xs">{(currentScenario.historicalMatch.similarity * 100).toFixed(0)}% Cosine Sim</div>
                </div>
                <p className="text-text-muted mb-4 text-xs">{currentScenario.historicalMatch.description}</p>
                <div className="bg-[#0c0c0c] border border-border-muted p-2 text-xs overflow-x-auto whitespace-pre">
                  {currentScenario.historicalMatch.diff.split('\n').map((line, i) => {
                     if (line.startsWith('+')) return <span key={i} className="text-primary block">{line}</span>;
                     if (line.startsWith('-')) return <span key={i} className="text-error line-through block">{line}</span>;
                     return <span key={i} className="block">{line}</span>;
                  })}
                </div>
                <button className="mt-4 text-primary underline text-xs w-full text-left" onClick={() => toast("Applying historical heuristic to context...")}>Inject Heuristic to Current Prompt</button>
              </div>
            ) : (
              <div className="text-text-muted">No historical matches loaded.</div>
            )}
          </div>
        </div>
      )}

      {/* Floating AI Chatbot Quick Access Button & Drawer (Always accessible) */}
      <div className="fixed bottom-5 right-5 z-50 flex flex-col items-end">
        {isChatWidgetOpen && (
          <div className="mb-3 animate-in fade-in slide-in-from-bottom-4 duration-200">
            <ChatbotView
              activeSession={activeSession}
              sessionDetails={sessionDetails}
              currentScenario={currentScenario}
              liveSessions={liveSessions}
              onSelectSession={(id) => {
                setActiveSession(id);
                setSessionId(id);
              }}
              mode="widget"
              onCloseWidget={() => setIsChatWidgetOpen(false)}
            />
          </div>
        )}
        <button
          onClick={() => setIsChatWidgetOpen((prev) => !prev)}
          className={`h-12 px-4 rounded-full shadow-2xl flex items-center gap-2 font-bold text-xs cursor-pointer transition-all duration-200 hover:scale-105 border ${
            isChatWidgetOpen
              ? 'bg-surface-container-highest text-primary border-primary'
              : 'bg-primary text-background border-primary-fixed hover:bg-tertiary-fixed'
          }`}
          title="FixForge AI Explainer Assistant"
        >
          <span className="material-symbols-outlined text-[20px]">
            {isChatWidgetOpen ? 'close' : 'smart_toy'}
          </span>
          <span>{isChatWidgetOpen ? 'Close AI Explainer' : 'Ask FixForge AI'}</span>
        </button>
      </div>

    </div>
  );
}
