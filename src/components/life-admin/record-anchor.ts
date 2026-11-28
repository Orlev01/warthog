// Reminder notifications use the query so the server can preserve the exact record
// through sign-in; older notifications, bookmarks and edit links use the hash.
// Only an opaque UUID may reach the row selector or the item's fallback address.
const RECORD_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function validRecordId(value: string | undefined): string | null {
  return value !== undefined && RECORD_ID.test(value) ? value.toLowerCase() : null;
}

export function recordAnchorId(search: string, hash: string): string | null {
  const records = new URLSearchParams(search).getAll("record");
  const queryId = records.length === 1 ? validRecordId(records[0]) : null;
  if (queryId) return queryId;
  return /^#record-/i.test(hash) ? validRecordId(hash.slice("#record-".length)) : null;
}
