/** What the tool files share: reading arguments, describing them in JSON Schema and the error a model may read. */
import { InputError } from '../providers/errors.ts';

export const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** A string argument, '' when absent (the REST API then says what is missing). Numbers are accepted: models often mix them up. */
export function text(args: Record<string, unknown>, name: string): string {
  const v = args[name];
  if (v === undefined || v === null) return '';
  if (typeof v === 'string') return v;
  if (typeof v === 'number') return String(v);
  throw new InputError(`${name} must be a string`);
}

export const string = (description: string) => ({ type: 'string', description });
export const integer = (description: string, extra: Record<string, unknown> = {}) => ({ type: 'integer', description, ...extra });
export const providerArg = string('Data provider id, as list_providers returns it, such as binance or yahoo');

/** An action that could not be carried out, with a message for the model. */
export class ActionError extends Error {}
