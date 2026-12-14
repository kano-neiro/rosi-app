export interface Env {
  HF_KEY: string
  BOT_TOKEN?: string
  SITE: string // public site root, e.g. https://kano-neiro.github.io/rosi-app/
  MODEL?: string // Higgsfield endpoint path, default marketing-studio/image/sunburst
  QUALITY?: string
  REQUIRE_TG?: string // '1' = only requests from inside Telegram may generate
  ADMIN_CHAT?: string // Telegram chats (comma separated) that get every print order (PDF + address)
  DB: D1Database
}
