import { DomainInvariantError } from './DomainErrors.ts';
import { ValueObject } from './ValueObject.ts';

export interface MoneyProps {
  amount: number;
  currency: 'USD' | 'UGX' | string;
}

export class Money extends ValueObject<MoneyProps> {
  private constructor(props: MoneyProps) {
    super(props);
  }

  static of(amount: number, currency: string): Money {
    if (!Number.isFinite(amount)) {
      throw new DomainInvariantError(`Invalid Money amount: ${amount}`);
    }
    return new Money({
      amount: Number(amount.toFixed(6)),
      currency: currency.trim().toUpperCase(),
    });
  }

  get amount(): number {
    return this.props.amount;
  }

  get currency(): string {
    return this.props.currency;
  }

  add(other: Money): Money {
    if (other.currency !== this.currency) {
      throw new DomainInvariantError(`Currency mismatch: ${this.currency} vs ${other.currency}`);
    }
    return Money.of(this.amount + other.amount, this.currency);
  }
}
