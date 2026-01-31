// Type declarations for Cloudflare Workers runtime

declare module "cloudflare:workers" {
  export class DurableObject {
    constructor(ctx: DurableObjectState, env: any);
  }

  export interface DurableObjectState {
    storage: Storage;
    waitUntil(promise: Promise<any>): void;
    abort(reason?: string): void;
  }

  export interface SqlStorage {
    exec(sql: string): SqlStorageCursor;
  }

  export interface SqlStorageCursor<T = any> {
    toArray(): T[];
    [Symbol.iterator](): Iterator<T>;
  }

  export interface DurableObjectNamespace<T extends DurableObject = DurableObject> {
    idFromName(name: string): DurableObjectId;
    get(id: DurableObjectId): T;
  }

  export interface DurableObjectId {
    toString(): string;
    equals(other: DurableObjectId): boolean;
  }

  export interface Storage {
    sql: SqlStorage;
    get<T = unknown>(key: string): Promise<T | undefined>;
    put<T>(key: string, value: T): Promise<void>;
    delete(key: string): Promise<boolean>;
    list<T = unknown>(options?: { prefix?: string; start?: string; end?: string; reverse?: boolean; limit?: number }): Promise<Map<string, T>>;
    transaction<T>(closure: () => Promise<T>): Promise<T>;
  }
}
