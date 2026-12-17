export class DomainError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = new.target.name;
    this.code = code;
  }
}

export class DomainInvariantError extends DomainError {
  constructor(message: string) {
    super('DOMAIN_INVARIANT_VIOLATION', message);
  }
}
