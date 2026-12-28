/** Settings > Performance: where heavy jobs run, and the benchmark Auto reads. */
import { useState } from 'react';
import { useStore } from '../../state/store';
import { loadBenchmark, type JobSetting } from '../../lib/benchmark';
import { BenchmarkSection } from '../BenchmarkSection';

const AUTO_NO_BENCHMARK = 'Run the benchmark to let Auto choose';

const JOB_OPTIONS: { value: JobSetting; label: string; hint: string }[] = [
  { value: 'browser', label: 'Browser', hint: 'Runs in this tab and stops when the tab closes.' },
  { value: 'server', label: 'Server', hint: 'Keeps running when the tab closes; the result shows when you reopen the chart or the strategy maker.' },
  { value: 'auto', label: 'Auto', hint: 'Each kind of job runs where the benchmark found it faster.' },
];

export function PerformancePage() {
  const jobPlace = useStore((s) => s.jobPlace);
  const setJobPlace = useStore((s) => s.setJobPlace);
  const [benchmark, setBenchmark] = useState(loadBenchmark);
  return (
    <section className="settings-group">
      <h3>Heavy jobs</h3>
      <div className="settings-card">
        <p className="hint">Chart indicators always run in the browser. On Server (or when Auto picks it), Pine and custom-code strategies run their code on the server machine.</p>
        <fieldset className="settings-row">
          <legend>Run backtests, optimizer, Monte Carlo and the strategy maker on</legend>
          {JOB_OPTIONS.map((o) => (
            <label key={o.value} className="settings-radio">
              <input type="radio" name="jobPlace" value={o.value} checked={jobPlace === o.value} onChange={() => setJobPlace(o.value)} />
              <span>
                <span className="settings-radio-label">{o.label}</span>
                <span className="hint settings-radio-hint">{o.value === 'auto' && !benchmark ? AUTO_NO_BENCHMARK : o.hint}</span>
              </span>
            </label>
          ))}
        </fieldset>
        <BenchmarkSection doc={benchmark} onDoc={setBenchmark} />
      </div>
    </section>
  );
}
