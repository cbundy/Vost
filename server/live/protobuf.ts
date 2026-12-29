/**
 * A minimal protobuf wire-format reader: enough to pick fields out of one
 * message by number, without a schema or a dependency. Varint and
 * length-delimited fields are returned; fixed-width fields are stepped over.
 * Throws on truncated or unreadable bytes.
 */

/** Field number -> the last value seen: a number (varint) or the bytes (length-delimited). */
export type ProtoFields = Map<number, number | Uint8Array>;

export function readFields(bytes: Uint8Array): ProtoFields {
  const fields: ProtoFields = new Map();
  eachField(bytes, (field, value) => fields.set(field, value));
  return fields;
}

/** Every value of a repeated field, in the order sent. */
export function readRepeated(bytes: Uint8Array, wanted: number): Array<number | Uint8Array> {
  const values: Array<number | Uint8Array> = [];
  eachField(bytes, (field, value) => {
    if (field === wanted) values.push(value);
  });
  return values;
}

function eachField(bytes: Uint8Array, found: (field: number, value: number | Uint8Array) => void): void {
  let at = 0;

  const varint = (): number => {
    let value = 0;
    // A varint is at most 10 bytes; multiplying (not shifting) keeps values past 32 bits.
    for (let i = 0, scale = 1; i < 10; i++, scale *= 128) {
      if (at >= bytes.length) throw new Error('truncated protobuf message');
      const b = bytes[at++];
      value += (b & 0x7f) * scale;
      if (b < 0x80) return value;
    }
    throw new Error('protobuf varint too long');
  };

  const take = (n: number): Uint8Array => {
    if (n > bytes.length - at) throw new Error('truncated protobuf message');
    const part = bytes.subarray(at, at + n);
    at += n;
    return part;
  };

  while (at < bytes.length) {
    const tag = varint();
    const field = Math.floor(tag / 8);
    const wire = tag % 8;
    if (wire === 0) found(field, varint());
    else if (wire === 2) found(field, take(varint()));
    else if (wire === 1) take(8);
    else if (wire === 5) take(4);
    else throw new Error(`unsupported protobuf wire type ${wire}`);
  }
}
