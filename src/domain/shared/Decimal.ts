import { DomainInvariantError } from './DomainErrors.ts';

export class Decimal {
  readonly value: number;

  private constructor(value: number) {
    this.value = value;
  }

  static from(raw: number, scale = 8): Decimal {
    if (!Number.isFinite(raw)) {
      throw new DomainInvariantError(`Invalid Decimal value: ${raw}`);
    }
    return new Decimal(Number(raw.toFixed(scale)));
  }

  add(other: Decimal): Decimal {
    return Decimal.from(this.value + other.value);
  }

  sub(other: Decimal): Decimal {
    return Decimal.from(this.value - other.value);
  }

  mul(other: Decimal): Decimal {
    return Decimal.from(this.value * other.value);
  }
}
