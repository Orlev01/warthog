// GET /api/vault/files/<id>: the sealed bytes of one of the signed-in person's protected files,
// for their device to open (docs/adr/vault-details.md). The bytes are the device's envelope
// (nonce || ciphertext || tag) exactly as uploaded: nothing is decrypted here, and only the
// owner's own file is ever returned (another person's id, a malformed one or a missing blob is a
// plain 404).
import { z } from "zod";

import type { Db } from "../db/index";
import type { BlobStore } from "./blob";
import type { Clock } from "../seams/clock";
import { verifySession } from "../auth/session";
import { getProtectedFileBytes } from "./protected-files";

export function createProtectedDownloadHandler(deps: { db: Db; blob: BlobStore; clock: Clock }) {
  return async (request: Request, id: string): Promise<Response> => {
    const headers = { "cache-control": "private, no-store", "x-content-type-options": "nosniff" };
    const token = request.headers.get("cookie")?.split(";").map((part) => part.trim()).find((part) => part.startsWith("__Host-wh_session="))?.slice("__Host-wh_session=".length);
    const session = token ? await verifySession(deps.db, token, { clock: deps.clock }) : null;
    if (!session) return new Response(null, { status: 401, headers });
    if (!z.uuid().safeParse(id).success) return new Response(null, { status: 404, headers });
    const bytes = await getProtectedFileBytes(deps.db, deps.blob, session.userId, id);
    if (!bytes) return new Response(null, { status: 404, headers });
    return new Response(new Uint8Array(bytes), {
      headers: { ...headers, "content-type": "application/octet-stream", "content-length": String(bytes.byteLength) },
    });
  };
}
