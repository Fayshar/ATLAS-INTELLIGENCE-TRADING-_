export abstract class Entity<TId extends string = string> {
  readonly id: TId;

  constructor(id: TId) {
    this.id = id;
  }

  equals(other?: Entity<TId>): boolean {
    return Boolean(other && other.id === this.id);
  }
}
