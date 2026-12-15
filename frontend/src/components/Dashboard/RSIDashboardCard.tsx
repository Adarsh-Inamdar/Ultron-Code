import { useCallback, useEffect, useState } from 'react';
import { Brain, Cpu, Play, RefreshCw, ShieldCheck } from 'lucide-react';
import {
  fetchCognitivePlan,
  fetchRSIStatus,
  runRSICycle,
  type CognitivePlanResponse,
  type RSIStatusData,
} from '../../lib/api';

export function RSIDashboardCard() {
  const [status, setStatus] = useState<RSIStatusData | null>(null);
  const [topic, setTopic] = useState('');
  const [planQuery, setPlanQuery] = useState('');
  const [plan, setPlan] = useState<CognitivePlanResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [running, setRunning] = useState(false);
  const [planning, setPlanning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchRSIStatus();
      setStatus(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load RSI status');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleRun = async () => {
    setRunning(true);
    setError(null);
    try {
      const topics = topic
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);
      await runRSICycle({ topics, enable_evolution: true });
      setTopic('');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'RSI cycle failed');
    } finally {
      setRunning(false);
    }
  };

  const handlePlan = async () => {
    const clean = planQuery.trim();
    if (!clean) return;
    setPlanning(true);
    setError(null);
    try {
      const result = await fetchCognitivePlan(clean);
      setPlan(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Cognitive plan failed');
    } finally {
      setPlanning(false);
    }
  };

  const latest = status?.cycles?.[status.cycles.length - 1] ?? null;

  return (
    <div className="hud-panel p-5 mt-4">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div className="flex items-center gap-2">
          <Brain size={15} style={{ color: 'var(--color-accent)' }} />
          <span className="hud-label">Recursive Self-Improvement &amp; Stage 7</span>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          disabled={loading}
          className="text-xs px-2.5 py-1 rounded border flex items-center gap-1.5 cursor-pointer"
          style={{
            borderColor: 'var(--color-border)',
            color: 'var(--color-text-secondary)',
          }}
        >
          <RefreshCw size={12} className={loading ? 'animate-spin' : ''} />
          Refresh
        </button>
      </div>

      <div className="flex flex-wrap gap-2 mb-3">
        <input
          type="text"
          value={topic}
          onChange={(e) => setTopic(e.target.value)}
          placeholder="Optional web research topic(s), comma-separated..."
          className="flex-1 min-w-[220px] px-3 py-1.5 text-xs rounded border bg-transparent"
          style={{
            borderColor: 'var(--color-border)',
            color: 'var(--color-text)',
          }}
        />
        <button
          type="button"
          onClick={() => void handleRun()}
          disabled={running}
          className="text-xs px-3 py-1.5 rounded font-medium flex items-center gap-1.5 cursor-pointer"
          style={{
            backgroundColor: 'var(--color-accent)',
            color: '#fff',
            opacity: running ? 0.6 : 1,
          }}
        >
          <Play size={12} />
          {running ? 'Running Cycle...' : 'Run RSI + Evolve'}
        </button>
      </div>

      <div className="flex flex-wrap gap-2 mb-4">
        <input
          type="text"
          value={planQuery}
          onChange={(e) => setPlanQuery(e.target.value)}
          placeholder="Test System 1 / System 2 rollout planner on a query..."
          className="flex-1 min-w-[220px] px-3 py-1.5 text-xs rounded border bg-transparent"
          style={{
            borderColor: 'var(--color-border)',
            color: 'var(--color-text)',
          }}
        />
        <button
          type="button"
          onClick={() => void handlePlan()}
          disabled={planning || !planQuery.trim()}
          className="text-xs px-3 py-1.5 rounded border flex items-center gap-1.5 cursor-pointer"
          style={{
            borderColor: 'var(--color-border)',
            color: 'var(--color-text)',
            opacity: planning || !planQuery.trim() ? 0.6 : 1,
          }}
        >
          <Cpu size={12} />
          {planning ? 'Simulating...' : 'Simulate Plan'}
        </button>
      </div>

      {error && (
        <div className="text-xs mb-3" style={{ color: '#ef4444' }}>
          {error}
        </div>
      )}

      {plan && (
        <div
          className="mb-4 p-3 rounded border text-xs flex flex-wrap items-center justify-between gap-2"
          style={{ borderColor: 'var(--color-border)', color: 'var(--color-text-secondary)' }}
        >
          <div>
            <span className="font-semibold" style={{ color: 'var(--color-text)' }}>
              {plan.mode.toUpperCase()}
            </span>{' '}
            · class={plan.query_class} · strategy={plan.chosen_strategy}
          </div>
          <div className="hud-mono">
            p(success)={plan.prediction.expected_success} · unc={plan.prediction.uncertainty} · ucb=
            {plan.prediction.ucb_score}
          </div>
        </div>
      )}

      {status && (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div className="p-3 rounded border" style={{ borderColor: 'var(--color-border)' }}>
              <div className="hud-label mb-1">Cycles</div>
              <div className="hud-mono text-lg font-semibold" style={{ color: 'var(--color-text)' }}>
                {status.cycles.length}
              </div>
            </div>
            <div className="p-3 rounded border" style={{ borderColor: 'var(--color-border)' }}>
              <div className="hud-label mb-1">Discovered Skills</div>
              <div className="hud-mono text-lg font-semibold" style={{ color: 'var(--color-text)' }}>
                {status.discovered_skills.length}
              </div>
            </div>
            <div className="p-3 rounded border" style={{ borderColor: 'var(--color-border)' }}>
              <div className="hud-label mb-1">World Model</div>
              <div className="hud-mono text-lg font-semibold" style={{ color: 'var(--color-text)' }}>
                {status.world_model.transition_count}
              </div>
              <div className="text-[11px]" style={{ color: 'var(--color-text-tertiary)' }}>
                MAE: {status.world_model.mean_calibration_error}
              </div>
            </div>
            <div className="p-3 rounded border" style={{ borderColor: 'var(--color-border)' }}>
              <div className="hud-label mb-1">Pareto Frontier</div>
              <div className="hud-mono text-lg font-semibold" style={{ color: 'var(--color-text)' }}>
                {status.evolution_frontier.length}
              </div>
            </div>
          </div>

          {status.evolution_frontier.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-1.5">
              {status.evolution_frontier.slice(0, 4).map((g) => (
                <span
                  key={g.genome_id}
                  className="text-[11px] px-2 py-0.5 rounded border hud-mono"
                  style={{
                    borderColor: 'var(--color-border)',
                    color: 'var(--color-text-secondary)',
                  }}
                >
                  {g.agent_type} · t={g.max_turns} · temp={g.temperature} · acc={g.accuracy.toFixed(2)}
                </span>
              ))}
            </div>
          )}
        </>
      )}

      {latest && (
        <div
          className="mt-3 pt-3 border-t flex flex-wrap items-center justify-between gap-2 text-xs"
          style={{ borderColor: 'var(--color-border)', color: 'var(--color-text-secondary)' }}
        >
          <div className="flex items-center gap-1.5">
            <ShieldCheck size={13} style={{ color: latest.accepted ? '#22c55e' : '#eab308' }} />
            <span>
              Last cycle:{' '}
              {latest.accepted ? 'accepted' : latest.rolled_back ? 'rolled back' : 'skipped'}
            </span>
          </div>
          <div className="hud-mono">
            eval: {latest.eval_before ?? '-'} → {latest.eval_after ?? '-'} · traces:{' '}
            {latest.traces_analyzed}
          </div>
        </div>
      )}
    </div>
  );
}
