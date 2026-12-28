/** What leaves the server when an alert fires: the Telegram message and the webhook call. */
import type { Alert } from '../../shared/alerts.ts';
import { alertMessage, type Telegram } from './telegram.ts';
import { webhookHost, type Webhook } from './webhook.ts';

export type DeliveryPatch = Pick<Alert, 'telegram' | 'telegramError' | 'webhook' | 'webhookError'>;

export interface DeliveryDeps {
  telegram: Telegram;
  webhook: Webhook;
  log: (line: string) => void;
  record(id: string, triggeredAt: number | null, patch: DeliveryPatch): Promise<void>;
}

/** A note that is a JSON object or list is the body itself; any other one is wrapped. */
export function webhookBody(a: Alert): string {
  const message = a.message ?? a.note;
  try {
    const parsed: unknown = JSON.parse(message);
    if (parsed !== null && typeof parsed === 'object') return message;
  } catch {
    /* plain words */
  }
  const { id, symbol, provider, interval, conditions } = a;
  return JSON.stringify({ text: alertMessage(a), alert: { id, symbol, provider, interval, conditions, price: a.triggerPrice, firedAt: a.triggeredAt } });
}

/** One delivery per firing, run after the trigger is saved and announced; never throws. */
export function createDelivery({ telegram, webhook, log, record }: DeliveryDeps): (a: Alert) => Promise<void> {
  const toTelegram = async (a: Alert): Promise<DeliveryPatch> => {
    if (!telegram.configured) return { telegram: 'off' };
    const result = await telegram.send(alertMessage(a));
    log(`[alerts] ${a.id} telegram ${result.ok ? 'sent' : `failed: ${result.reason}`}`);
    return result.ok ? { telegram: 'sent' } : { telegram: 'failed', telegramError: result.reason };
  };

  const toWebhook = async (a: Alert): Promise<DeliveryPatch> => {
    const url = a.notify.webhook;
    if (!url) return {};
    const result = await webhook.send(url, webhookBody(a));
    log(`[alerts] ${a.id} webhook to ${webhookHost(url)} ${result.ok ? 'sent' : `failed: ${result.reason}`}`);
    return result.ok ? { webhook: 'sent' } : { webhook: 'failed', webhookError: result.reason };
  };

  return async (a) => {
    try {
      const [sentTelegram, sentWebhook] = await Promise.all([toTelegram(a), toWebhook(a)]);
      await record(a.id, a.triggeredAt, { ...sentTelegram, ...sentWebhook });
    } catch (err) {
      log(`[alerts] ${a.id} delivery result not saved: ${err instanceof Error ? err.message : String(err)}`);
    }
  };
}
