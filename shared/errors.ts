/** The errors both the server and the shared parsers raise. Plain classes (erasable syntax only). */

/** The request itself is wrong (400). */
export class InputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InputError';
  }
}
