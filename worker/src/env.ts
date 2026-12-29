export interface Env {
  HF_KEY: string
  FAL_KEY?: string
  BOT_TOKEN?: string
  SITE: string // public site root, e.g. https://kano-neiro.github.io/rosi-app/
  MODEL?: string // Higgsfield endpoint path, default marketing-studio/image/sunburst
  QUALITY?: string
  REQUIRE_TG?: string // '1' = only requests from inside Telegram may generate
  ADMIN_CHAT?: string // Telegram chats (comma separated) that get every print order (PDF + address)
  AITOLE_KEY?: string // Aitole API key (sk_live_… or sk_test_…); without it payments are in test mode
  AITOLE_HOOK_SECRET?: string // Aitole webhook signing secret (optional: the server also checks the checkout itself)
  SWAP_V2?: string // '1' = every order uses the whole-figure swap (otherwise only the owners)
  TEST_MODEL?: string // image model for the testers' whole-figure swap orders, e.g. meta/muse-image-2.0/edit (default: MODEL)
  SWAP_CHECK?: string // '1' = check every redrawn page (fit, zoom, hero inside) and redraw bad ones; needs the paid plan (CPU)
  DB: D1Database
}
