export type DomainResult<T, E = string> =
  | { ok: true; value: T }
  | { ok: false; error: E };

export function domainOk<T>(value: T): DomainResult<T, never> {
  return { ok: true, value };
}

export function domainErr<E>(error: E): DomainResult<never, E> {
  return { ok: false, error };
}
