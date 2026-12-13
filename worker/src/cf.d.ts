// Minimal Cloudflare runtime types used here (keeps the build free of extra packages).
interface D1Result<T = unknown> { results: T[]; meta: { changes: number } }
interface D1PreparedStatement {
  bind(...v: unknown[]): D1PreparedStatement
  first<T = unknown>(): Promise<T | null>
  all<T = unknown>(): Promise<D1Result<T>>
  run(): Promise<D1Result>
}
interface D1Database { prepare(sql: string): D1PreparedStatement }
interface ScheduledController { scheduledTime: number; cron: string }
interface ExecutionContext { waitUntil(p: Promise<unknown>): void }
