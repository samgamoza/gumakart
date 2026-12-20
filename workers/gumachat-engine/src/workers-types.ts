/** The small part of Cloudflare's Workers types the engine uses (see tsconfig.json for why). */
export interface Hyperdrive {
  readonly connectionString: string;
}

/** Hono's copy of the Workers ExecutionContext, so the entry point and the app agree. */
export type { ExecutionContext } from "hono";

/** Queues (slice 3): the producer binding. */
export interface Queue<Body = unknown> {
  send(body: Body, options?: { delaySeconds?: number; contentType?: "json" | "text" | "bytes" | "v8" }): Promise<void>;
}

export interface QueueMessage<Body = unknown> {
  readonly id: string;
  readonly timestamp: Date;
  readonly body: Body;
  readonly attempts: number;
  ack(): void;
  retry(options?: { delaySeconds?: number }): void;
}

export interface MessageBatch<Body = unknown> {
  readonly queue: string;
  readonly messages: readonly QueueMessage<Body>[];
  ackAll(): void;
  retryAll(options?: { delaySeconds?: number }): void;
}
