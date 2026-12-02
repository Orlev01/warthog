// Whether a provider tool's arguments carry card details (provider-mcp-client ADR amendment,
// 2 December 2026). Warthog releases a card for the person's agent to pay on a merchant's own
// page; it never passes card details through to a provider-hosted tool (brief: Warthog does
// not process payments, and never stores card numbers in plain text). A provider's checkout
// schema can ask for them (Shop's payment.instruments[].credential), so such arguments are
// refused before an approval could hold them.

import { isIdentifierKey } from "./json-clean";
import { emptyCounts, maskLikelyCards } from "./text-filters";

// Fields that hold card details by name (lower-cased, letters only: "card_number",
// "cardNumber", "CVV2" and "security_code" all match).
const CARD_FIELD = /^(?:credentials?|cardnumber|pan|cvc|cvv|cvn|securitycode|cardsecuritycode|cardverificationvalue)$/;
// Far deeper than any real request; deeper input is refused rather than walked.
const MAX_DEPTH = 40;

function present(value: unknown): boolean {
  if (value === null || value === undefined || value === "") return false;
  if (Array.isArray(value)) return value.length > 0;
  if (typeof value === "object") return Object.keys(value).length > 0;
  return true;
}

function looksLikeCard(text: string): boolean {
  const counts = emptyCounts();
  maskLikelyCards(text, counts);
  return counts.cards > 0;
}

/** Whether `value` carries a card number or a card field: refused for a provider tool's arguments. */
export function carriesCardData(value: unknown, key?: string, depth = 0): boolean {
  if (depth > MAX_DEPTH) return true;
  if (key !== undefined && CARD_FIELD.test(key.toLowerCase().replace(/[^a-z]/g, "")) && present(value)) return true;
  if (typeof value === "string" || typeof value === "number") {
    // An id the service needs back (a variant id, a link) is never read as a card.
    if (key !== undefined && isIdentifierKey(key)) return false;
    return looksLikeCard(String(value));
  }
  if (Array.isArray(value)) return value.some((item) => carriesCardData(item, key, depth + 1));
  if (value !== null && typeof value === "object")
    return Object.entries(value).some(([name, item]) => carriesCardData(item, name, depth + 1));
  return false;
}
