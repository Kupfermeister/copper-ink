export type Listener<T> = (event: T) => void;

/** Tiny typed event emitter: `on` returns an unsubscribe function; `emit` isolates listener errors. */
export class Emitter<T> {
  private listeners: Set<Listener<T>> = new Set();

  on(listener: Listener<T>): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  emit(event: T): void {
    // Iterate a snapshot so listeners may unsubscribe while being notified.
    for (const listener of [...this.listeners])
      try {
        listener(event);
      } catch (err) {
        console.error("[pencil-notes]", err);
      }
  }

  clear(): void {
    this.listeners.clear();
  }
}
