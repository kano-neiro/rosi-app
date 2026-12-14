// Prices in tenge. Shared by the app (what the customer sees) and the server (what the customer is charged).
// Preliminary: will move to the admin panel.
export const PRICES: Record<'ertegi' | 'boyamaq' | 'damu', { pdf?: number; print?: number }> = {
  ertegi: { pdf: 1490, print: 2950 },
  boyamaq: { pdf: 990, print: 1990 },
  damu: { pdf: 490 },
}
// "ертегі + боямақ" printed together, with a branded pencil as a gift
export const BUNDLE_PRICE = 4940
