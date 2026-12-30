/** The top bar's split Trade button, and the two dialogs it opens (mounted once by the app, under the confirm step). */
import { create } from 'zustand';
import { useStore } from '../../state/store';
import { TopBarPopover } from '../TopBarMore';
import { OrderTicket } from './OrderTicket';
import { TradeSettingsDialog } from './TradeSettingsDialog';

const useTradeDialog = create<{ open: 'ticket' | 'settings' | null }>(() => ({ open: null }));
const show = (open: 'ticket' | 'settings' | null) => useTradeDialog.setState({ open });

export const openTradeSettings = (): void => show('settings');

export function TradeDialogs() {
  const open = useTradeDialog((s) => s.open);
  if (open === 'ticket') return <OrderTicket onClose={() => show(null)} />;
  if (open === 'settings') return <TradeSettingsDialog onClose={() => show(null)} />;
  return null;
}

export function TradeButton() {
  const openPanel = () => {
    const s = useStore.getState();
    s.setDockTab('balances');
    s.setDockCollapsed(false);
  };
  return (
    <div className="trade-split">
      <button type="button" className="trade-split-main" onClick={() => show('ticket')} title="Order ticket">
        Trade
      </button>
      <TopBarPopover label="Trade menu" icon={<span aria-hidden="true">▾</span>} align="right" buttonClassName="trade-split-more">
        {(close) => (
          <>
            <div className="more-row">
              <button
                onClick={() => {
                  close();
                  show('settings');
                }}
              >
                Trade settings
              </button>
            </div>
            <div className="more-row">
              <button
                onClick={() => {
                  close();
                  openPanel();
                }}
              >
                Open trading panel
              </button>
            </div>
          </>
        )}
      </TopBarPopover>
    </div>
  );
}
