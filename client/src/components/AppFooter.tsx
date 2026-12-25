import { ChartRangeControl } from './ChartRangeControl';
import { ConnectionStatus } from './ConnectionStatus';
import { GitHubLink, HelpLink, UndoRedoButtons } from './topBarControls';

/**
 * The OpenMarket footer (docs/spikes/openmarket-theme/tokens.md, "Footer" and the placement map). The controls act on the
 * active chart; `chartId` keys the Range control, so a draft opened on one chart is never applied to another.
 */
export function AppFooter({ chartId }: { chartId: string }) {
  return (
    <footer className="app-footer">
      <div className="app-footer-left">
        <UndoRedoButtons />
        <span className="app-footer-sep" aria-hidden="true" />
        <GitHubLink iconOnly />
      </div>
      <div className="app-footer-right">
        <ChartRangeControl key={chartId} />
        <ConnectionStatus opens="up" />
        <HelpLink />
      </div>
    </footer>
  );
}
