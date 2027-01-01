import type { ChartEngineUnavailableError } from '../lib/chartEngine';

/** Shown instead of the app on an engine page when the browser cannot run its engine: a retry cannot help. */
export default function EngineUnavailable({ error }: { error: ChartEngineUnavailableError }) {
  return (
    <div className="startup-error" role="alert">
      <h1>This page needs {error.needs}</h1>
      <p>
        {`${error.page} draws the chart with ${error.engine}, and this browser gives it no ${error.needs}. The main page works without it.`}
      </p>
      <a href="/">Open the main page</a>
    </div>
  );
}
