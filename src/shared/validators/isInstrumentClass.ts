import { INSTRUMENT_CLASSES, type InstrumentClass } from '../constants/instrumentClasses.ts';

export function isInstrumentClass(value: unknown): value is InstrumentClass {
  return typeof value === 'string' && (INSTRUMENT_CLASSES as readonly string[]).includes(value);
}
