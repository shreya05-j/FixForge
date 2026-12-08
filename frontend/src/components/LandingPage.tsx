import { useEffect, useState } from 'react';
import {
  Activity,
  ArrowDown,
  ArrowRight,
  ArrowUpRight,
  Check,
  GitBranch,
  Layers3,
  ShieldCheck,
  Sparkles,
  TerminalSquare,
  Zap,
} from 'lucide-react';
import { api } from '../api/client';
import type { HealthInfo } from '../api/client';

interface LandingPageProps {
  onLaunch: () => void;
}

const workflow = [
  {
    number: '01',
    title: 'Understand the failure',
    detail: 'Gather repository context and diagnose the issue.',
    icon: GitBranch,
  },
  {
    number: '02',
    title: 'Build a repair',
    detail: 'Plan a focused change and review the proposed diff.',
    icon: Layers3,
  },
  {
    number: '03',
    title: 'Verify and review',
    detail: 'Inspect available checks, then guide or approve the next step.',
    icon: ShieldCheck,
  },
];

const capabilities = [
  {
    title: 'A visible repair pipeline',
    description: 'Follow planner, retriever, diagnoser, fixer, and verifier events as they happen.',
    icon: Activity,
  },
  {
    title: 'Evidence alongside the patch',
    description: 'Keep diffs, diagnosis, logs, session history, and confidence details together.',
    icon: TerminalSquare,
  },
  {
    title: 'Human-guided retries',
    description: 'Add direction to a retry instead of losing context when a patch needs another pass.',
    icon: Zap,
  },
];

function getHealthLabel(health: HealthInfo | null, error: string | null) {
  if (!health) return error ? 'Backend unavailable' : 'Checking backend';
  if (health.overall_mode === 'LIVE') return 'All systems live';
  if (health.status === 'healthy') return `API online · LLM ${health.llm_mode}`;
  return 'API reachable · services limited';
}

export default function LandingPage({ onLaunch }: LandingPageProps) {
  const [health, setHealth] = useState<HealthInfo | null>(null);
  const [healthError, setHealthError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void api.getHealth().then((result) => {
      if (!cancelled) {
        setHealth(result);
        setHealthError(null);
      }
    }).catch((error: unknown) => {
      if (!cancelled) {
        setHealthError(error instanceof Error ? error.message : 'Backend health is unavailable.');
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const healthColor = health?.status === 'healthy'
    ? 'bg-emerald-400'
    : healthError
      ? 'bg-rose-400'
      : 'bg-amber-400 animate-pulse';

  return (
    <main id="top" className="h-screen overflow-y-auto overflow-x-hidden scroll-smooth bg-[#0d0b12] text-[#eee9f8]">
      <div className="pointer-events-none fixed inset-0 overflow-hidden" aria-hidden="true">
        <div className="absolute -left-48 -top-56 h-[34rem] w-[34rem] rounded-full bg-violet-600/15 blur-[120px]" />
        <div className="absolute -right-40 top-40 h-[28rem] w-[28rem] rounded-full bg-cyan-500/10 blur-[120px]" />
        <div className="absolute inset-0 bg-[linear-gradient(rgba(255,255,255,0.025)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,0.025)_1px,transparent_1px)] bg-[size:48px_48px] [mask-image:linear-gradient(to_bottom,black,transparent_80%)]" />
      </div>

      <header className="sticky top-0 z-30 border-b border-white/10 bg-[#0d0b12]/80 backdrop-blur-xl">
        <nav className="mx-auto flex h-[72px] max-w-7xl items-center justify-between gap-5 px-5 sm:px-8" aria-label="Main navigation">
          <a href="#top" className="flex shrink-0 items-center gap-3 text-white no-underline">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl border border-violet-300/25 bg-violet-400/10 text-violet-200">
              <Sparkles size={18} />
            </span>
            <span className="text-lg font-bold tracking-tight">FixForge <span className="text-violet-300">AI</span></span>
          </a>

          <div className="hidden items-center gap-8 text-sm text-white/60 md:flex">
            <a className="transition hover:text-white" href="#workflow">How it works</a>
            <a className="transition hover:text-white" href="#capabilities">Capabilities</a>
          </div>

          <button
            type="button"
            onClick={onLaunch}
            className="inline-flex shrink-0 items-center gap-2 rounded-lg border border-violet-300/30 bg-violet-300/10 px-4 py-2.5 text-sm font-semibold text-violet-100 transition hover:border-violet-200/70 hover:bg-violet-300/20 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-300"
          >
            Open workspace
            <ArrowUpRight size={16} />
          </button>
        </nav>
      </header>

      <div className="relative mx-auto max-w-7xl px-5 sm:px-8">
        <section className="grid min-h-[650px] items-center gap-14 py-20 lg:grid-cols-[1.05fr_0.95fr] lg:py-24">
          <div className="max-w-2xl">
            <div className="mb-7 inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.04] px-3 py-1.5 text-[11px] font-semibold uppercase tracking-[0.16em] text-violet-200">
              <Sparkles size={13} />
              Autonomous program repair, made observable
            </div>

            <h1 className="text-balance text-5xl font-semibold leading-[1.05] tracking-[-0.055em] text-white sm:text-6xl lg:text-7xl">
              From failing tests
              <span className="block bg-gradient-to-r from-violet-200 via-violet-400 to-cyan-300 bg-clip-text text-transparent">
                to a clearer fix.
              </span>
            </h1>

            <p className="mt-7 max-w-xl text-base leading-7 text-white/60 sm:text-lg sm:leading-8">
              FixForge brings diagnosis, patch review, verification, and human guidance into one workspace for software repair.
            </p>

            <div className="mt-9 flex flex-col gap-3 sm:flex-row">
              <button
                type="button"
                onClick={onLaunch}
                className="group inline-flex items-center justify-center gap-3 rounded-xl bg-violet-300 px-6 py-3.5 text-sm font-bold text-[#171020] shadow-[0_8px_40px_rgba(167,139,250,0.22)] transition hover:-translate-y-0.5 hover:bg-violet-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-200"
              >
                Launch FixForge
                <ArrowRight size={17} className="transition-transform group-hover:translate-x-1" />
              </button>
              <a
                href="#workflow"
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/10 px-6 py-3.5 text-sm font-semibold text-white/80 no-underline transition hover:border-white/25 hover:bg-white/[0.04] hover:text-white"
              >
                Explore the workflow
                <ArrowDown size={16} />
              </a>
            </div>

            <div className="mt-9 flex flex-wrap items-center gap-x-6 gap-y-3 text-xs text-white/50">
              <span className="inline-flex items-center gap-2">
                <span className={`h-2 w-2 rounded-full ${healthColor}`} />
                {getHealthLabel(health, healthError)}
              </span>
              <span className="inline-flex items-center gap-2">
                <Check size={14} className="text-emerald-300" />
                Review remains in your hands
              </span>
            </div>
          </div>

          <div className="relative mx-auto w-full max-w-[540px]">
            <div className="absolute -inset-8 rounded-[2rem] bg-violet-500/10 blur-3xl" aria-hidden="true" />
            <div className="relative overflow-hidden rounded-2xl border border-white/10 bg-[#15121c]/90 shadow-2xl shadow-black/40">
              <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-violet-200/80">Workflow overview</p>
                  <p className="mt-1 text-sm font-semibold text-white">One trace, from context to review</p>
                </div>
                <div className="flex gap-1.5" aria-hidden="true">
                  <span className="h-2 w-2 rounded-full bg-white/15" />
                  <span className="h-2 w-2 rounded-full bg-white/15" />
                  <span className="h-2 w-2 rounded-full bg-violet-300/70" />
                </div>
              </div>

              <div className="space-y-3 p-5 sm:p-6">
                {[
                  { label: '01', title: 'Understand', caption: 'Repository context and diagnosis', icon: GitBranch, tint: 'text-cyan-200 bg-cyan-300/10 border-cyan-200/15' },
                  { label: '02', title: 'Repair', caption: 'Plan and inspect a proposed diff', icon: Layers3, tint: 'text-violet-200 bg-violet-300/10 border-violet-200/15' },
                  { label: '03', title: 'Verify', caption: 'Review available test and sandbox results', icon: ShieldCheck, tint: 'text-emerald-200 bg-emerald-300/10 border-emerald-200/15' },
                ].map((step, index) => {
                  const Icon = step.icon;
                  return (
                    <div key={step.label} className="relative flex items-center gap-4 rounded-xl border border-white/[0.07] bg-white/[0.025] p-4">
                      {index < 2 && <span className="absolute -bottom-3 left-[30px] z-10 h-3 w-px bg-gradient-to-b from-white/20 to-transparent" aria-hidden="true" />}
                      <span className="font-mono text-[10px] text-white/35">{step.label}</span>
                      <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border ${step.tint}`}>
                        <Icon size={18} />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold text-white">{step.title}</p>
                        <p className="mt-1 text-xs leading-5 text-white/45">{step.caption}</p>
                      </div>
                      <ArrowRight size={15} className="shrink-0 text-white/25" />
                    </div>
                  );
                })}
              </div>

              <div className="mx-5 mb-5 flex items-center justify-between rounded-lg border border-white/[0.07] bg-black/20 px-4 py-3 text-xs">
                <span className="text-white/45">Human review</span>
                <span className="inline-flex items-center gap-2 font-medium text-white/75">
                  <ShieldCheck size={14} className="text-emerald-300" />
                  Review before action
                </span>
              </div>
            </div>
          </div>
        </section>

        <section id="capabilities" className="scroll-mt-24 border-t border-white/[0.08] py-20">
          <div className="mb-10 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.18em] text-violet-300">Built for the full loop</p>
              <h2 className="mt-3 text-3xl font-semibold tracking-tight text-white sm:text-4xl">Everything important stays visible.</h2>
            </div>
            <p className="max-w-md text-sm leading-6 text-white/50">
              Move from a failure signal to a reviewed repair without losing the trail of what happened.
            </p>
          </div>

          <div className="grid gap-4 md:grid-cols-3">
            {capabilities.map((item, index) => {
              const Icon = item.icon;
              return (
                <article key={item.title} className="group rounded-2xl border border-white/[0.08] bg-white/[0.025] p-6 transition hover:-translate-y-1 hover:border-violet-300/25 hover:bg-white/[0.045]">
                  <span className="mb-8 flex h-11 w-11 items-center justify-center rounded-xl border border-violet-200/15 bg-violet-300/10 text-violet-200">
                    <Icon size={20} />
                  </span>
                  <p className="font-mono text-[10px] text-white/35">0{index + 1} / CAPABILITY</p>
                  <h3 className="mt-2 text-lg font-semibold text-white">{item.title}</h3>
                  <p className="mt-3 text-sm leading-6 text-white/50">{item.description}</p>
                </article>
              );
            })}
          </div>
        </section>

        <section id="workflow" className="scroll-mt-24 border-t border-white/[0.08] py-20">
          <div className="grid gap-12 lg:grid-cols-[0.75fr_1.25fr]">
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.18em] text-cyan-200">A guided path</p>
              <h2 className="mt-3 text-3xl font-semibold tracking-tight text-white sm:text-4xl">Understand every step. Choose what happens next.</h2>
              <p className="mt-5 max-w-md text-sm leading-6 text-white/50">
                Start an analysis or open an existing session, then use the workspace to inspect evidence and guide the repair.
              </p>
              <button
                type="button"
                onClick={onLaunch}
                className="mt-7 inline-flex items-center gap-2 text-sm font-semibold text-violet-200 transition hover:text-white"
              >
                Go to the workspace <ArrowUpRight size={16} />
              </button>
            </div>

            <div className="space-y-3">
              {workflow.map((step) => {
                const Icon = step.icon;
                return (
                  <div key={step.number} className="flex gap-5 rounded-xl border border-white/[0.08] bg-white/[0.025] p-5 sm:p-6">
                    <span className="pt-1 font-mono text-xs text-violet-300">{step.number}</span>
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-white/[0.05] text-white/75">
                      <Icon size={18} />
                    </span>
                    <div>
                      <h3 className="font-semibold text-white">{step.title}</h3>
                      <p className="mt-1 text-sm leading-6 text-white/50">{step.detail}</p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        <section className="mb-12 overflow-hidden rounded-2xl border border-violet-200/15 bg-gradient-to-r from-violet-500/15 via-[#21182d] to-cyan-500/10 px-6 py-10 sm:px-10 sm:py-12">
          <div className="flex flex-col items-start justify-between gap-7 md:flex-row md:items-center">
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.16em] text-violet-200">Ready when you are</p>
              <h2 className="mt-3 text-2xl font-semibold text-white sm:text-3xl">Open your FixForge workspace.</h2>
              <p className="mt-2 text-sm text-white/55">Your sessions, repair traces, memory, and tools are one click away.</p>
            </div>
            <button
              type="button"
              onClick={onLaunch}
              className="inline-flex shrink-0 items-center gap-3 rounded-xl bg-white px-5 py-3.5 text-sm font-bold text-[#171020] transition hover:-translate-y-0.5 hover:bg-violet-100"
            >
              Enter workspace <ArrowRight size={17} />
            </button>
          </div>
        </section>

        <footer className="flex flex-col gap-3 border-t border-white/[0.08] py-6 text-xs text-white/40 sm:flex-row sm:items-center sm:justify-between">
          <span>FixForge AI · Autonomous program repair workspace</span>
          <span className="inline-flex items-center gap-2">
            <span className={`h-1.5 w-1.5 rounded-full ${healthColor}`} />
            {getHealthLabel(health, healthError)}
          </span>
        </footer>
      </div>
    </main>
  );
}
