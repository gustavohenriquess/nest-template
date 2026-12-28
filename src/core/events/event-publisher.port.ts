export const EVENT_PUBLISHER = Symbol('EVENT_PUBLISHER');

export interface DomainEvent {
  readonly eventName: string;
}

export interface EventPublisher {
  /**
   * Resolves after every listener has finished. A listener error rejects the
   * promise only when the listener opts in with `suppressErrors: false`.
   */
  publish(event: DomainEvent): Promise<void>;
}
