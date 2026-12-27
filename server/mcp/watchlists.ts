/**
 * The action tools that change the watchlists: the same `watchlists.v1` document the page keeps, changed with
 * the page's own operations (`shared/watchlist.ts`) and reported to the open pages, which re-read it.
 */
import { DEMO_CATALOG } from '../../shared/demoCatalog.ts';
import type { ProviderInfo } from '../../shared/market.ts';
import {
  WATCHLISTS_KEY,
  addItem,
  createList,
  hasItem,
  parseWatchlistState,
  removeItem,
  seedWatchlists,
  type SeedProvider,
  type WatchList,
  type WatchlistState,
} from '../../shared/watchlist.ts';
import { queryApi } from '../api.ts';
import { InputError, NotFoundError } from '../providers/errors.ts';
import { NOT_WRITABLE, saveFailed } from '../settings/route.ts';
import { ActionError, PREFIXED_SYMBOL, string, symbolProviderArg, text } from './args.ts';
import type { Args, Tool, ToolDeps } from './tools.ts';

export const MAX_NAME = 80;
export const MAX_SYMBOL = 64;

/** A trimmed argument of 1 to `max` characters. */
function required(args: Args, name: string, max: number): string {
  const value = text(args, name).trim();
  if (!value) throw new InputError(`Missing ${name}`);
  if (value.length > max) throw new InputError(`${name} must be at most ${max} characters`);
  return value;
}

/** The list or section a call names, by id or else by name (case-insensitive). */
function pick<T extends { id: string; name: string }>(items: readonly T[], wanted: string, what: 'list' | 'section'): T {
  const byId = items.find((i) => i.id === wanted);
  if (byId) return byId;
  const named = items.filter((i) => i.name.toLowerCase() === wanted.toLowerCase());
  if (named.length === 1) return named[0]!;
  const choices = (named.length ? named : items).map((i) => `"${i.name}" (id ${i.id})`).join(', ');
  if (named.length) throw new InputError(`More than one ${what} is named "${wanted}": give the id of one of ${choices}`);
  throw new NotFoundError(`No ${what} "${wanted}"; the ${what}s are ${choices}`);
}

const listOf = (state: WatchlistState, args: Args): WatchList => {
  const wanted = text(args, 'list').trim();
  return wanted ? pick(state.lists, wanted, 'list') : state.lists.find((l) => l.id === state.activeListId)!;
};

/**
 * Changes the stored watchlists in one step and tells the open pages. With nothing stored the change starts
 * from the "Default" list the page shows, so it does not swap those symbols for only the new one.
 */
async function change<T>(deps: ToolDeps, signal: AbortSignal | undefined, apply: (state: WatchlistState) => { state: WatchlistState; result: T }): Promise<T> {
  if (!(await deps.settings.writable)) throw new ActionError(NOT_WRITABLE);
  const listed = (await queryApi(deps.api, '/api/providers', {}, signal)) as ProviderInfo[];
  const seedFrom: SeedProvider[] = [...listed, DEMO_CATALOG];
  let done: { result: T } | undefined;
  try {
    await deps.settings.update(WATCHLISTS_KEY, (current) => {
      const stored = current === undefined ? seedWatchlists(seedFrom) : parseWatchlistState(current);
      // Never written over: it may hold lists a newer Vost understands.
      if (!stored) throw new ActionError('The stored watchlists cannot be read, so they were left as they are');
      const next = apply(stored);
      done = next;
      return next.state;
    });
  } catch (err) {
    if (err instanceof InputError || err instanceof NotFoundError || err instanceof ActionError) throw err;
    throw new ActionError(saveFailed(err instanceof Error ? err.message : String(err)));
  }
  deps.settingsChanges.emit(WATCHLISTS_KEY, null);
  return done!.result;
}

const listArg = string('List id or name, as list_watchlists returns it (default: the active list)');
const symbolArg = string(`Symbol as the provider writes it, such as BTCUSDT (search_symbols finds it), ${PREFIXED_SYMBOL}`);
const summary = (l: WatchList) => ({ id: l.id, name: l.name });

export const WATCHLIST_TOOLS: readonly Tool[] = [
  {
    name: 'create_watchlist',
    description: 'Create an empty watchlist in Vost. The list the user is looking at stays the active one.',
    inputSchema: { type: 'object', properties: { name: string(`Name of the list, at most ${MAX_NAME} characters`) }, required: ['name'] },
    readOnly: false,
    run: async (deps, args, signal, note) => {
      const name = required(args, 'name', MAX_NAME);
      const list = await change(deps, signal, (state) => {
        const next = { ...createList(state, name), activeListId: state.activeListId };
        return { state: next, result: next.lists.at(-1)! };
      });
      if (note) note.facts.id = list.id;
      return { list };
    },
  },
  {
    name: 'add_to_watchlist',
    description: 'Add a symbol to a watchlist in Vost. An open Vost page shows it at once.',
    inputSchema: {
      type: 'object',
      properties: {
        provider: symbolProviderArg,
        symbol: symbolArg,
        label: string('Name shown for the symbol (default: the symbol)'),
        list: listArg,
        section: string('Section id or name in that list (default: its first section)'),
      },
      required: ['symbol'],
    },
    readOnly: false,
    run: async (deps, args, signal, note) => {
      const provider = text(args, 'provider');
      const listed = (await queryApi(deps.api, '/api/providers', {}, signal)) as ProviderInfo[];
      if (!listed.some((p) => p.id === provider)) throw new InputError(`Unknown provider "${provider}"; the providers are ${listed.map((p) => p.id).join(', ')}`);
      const symbol = required(args, 'symbol', MAX_SYMBOL);
      const label = text(args, 'label').trim();
      if (label.length > MAX_NAME) throw new InputError(`label must be at most ${MAX_NAME} characters`);
      const wantedSection = text(args, 'section').trim();
      return change(deps, signal, (state) => {
        const list = listOf(state, args);
        const section = wantedSection ? pick(list.sections, wantedSection, 'section') : list.sections[0]!;
        if (hasItem(list, provider, symbol)) throw new InputError(`${symbol} (${provider}) is already on the list "${list.name}"`);
        if (note) note.facts.list = list.id;
        return {
          state: addItem(state, list.id, { providerId: provider, symbol, label: label || symbol }, section.id),
          result: { added: { provider, symbol }, list: summary(list), section: { id: section.id, name: section.name } },
        };
      });
    },
  },
  {
    name: 'remove_from_watchlist',
    description: 'Remove a symbol from a watchlist in Vost, with its note and tags.',
    inputSchema: { type: 'object', properties: { provider: symbolProviderArg, symbol: symbolArg, list: listArg }, required: ['symbol'] },
    readOnly: false,
    destructive: true,
    run: async (deps, args, signal, note) => {
      const provider = required(args, 'provider', MAX_SYMBOL);
      const symbol = required(args, 'symbol', MAX_SYMBOL);
      return change(deps, signal, (state) => {
        const list = listOf(state, args);
        if (!hasItem(list, provider, symbol)) throw new InputError(`${symbol} (${provider}) is not on the list "${list.name}"`);
        if (note) note.facts.list = list.id;
        return { state: removeItem(state, list.id, provider, symbol), result: { removed: { provider, symbol }, list: summary(list) } };
      });
    },
  },
];
