import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  vi.resetModules();
  vi.stubEnv('VITE_API_URL', '');
  fetchMock.mockReset();
  globalThis.fetch = fetchMock;
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('RSI API helpers', () => {
  it('fetches RSI status from /v1/rsi/status', async () => {
    const sample = {
      cycles: [],
      discovered_skills: [{ name: 'web_search_file_write' }],
      router_policy: { policy_map: { short: 'fast-model' } },
      world_model: { transition_count: 4, mean_calibration_error: 0.1 },
      evolution_frontier: [],
    };
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify(sample), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    const { fetchRSIStatus } = await import('./api');
    const res = await fetchRSIStatus();
    expect(res.world_model.transition_count).toBe(4);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/v1/rsi/status');
  });

  it('posts topics to /v1/rsi/run and queries /v1/rsi/plan', async () => {
    fetchMock
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ accepted: true, acquired_topics: 1 }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            mode: 'system2',
            query_class: 'math',
            chosen_strategy: 'orchestrator:t8',
            prediction: {
              strategy_key: 'orchestrator:t8',
              query_class: 'math',
              expected_success: 0.85,
              expected_latency: 1.2,
              expected_steps: 2,
              uncertainty: 0.35,
              ucb_score: 0.94,
            },
            alternatives: [],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      );

    const { fetchCognitivePlan, runRSICycle } = await import('./api');
    const run = await runRSICycle({ topics: ['rl agents'], enable_evolution: true });
    expect(run.accepted).toBe(true);

    const plan = await fetchCognitivePlan('Solve x^2 = 4');
    expect(plan.mode).toBe('system2');
    expect(plan.chosen_strategy).toBe('orchestrator:t8');
  });
});
