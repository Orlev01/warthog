import { loadConfig } from "@/server/config";
import { getServerDb } from "@/server/db/server";
import { selectBlobStore } from "@/server/storage/blob";
import { systemClock } from "@/server/seams/clock";
import { createProtectedDownloadHandler } from "@/server/storage/protected-download";

export async function GET(request: Request, context: { params: Promise<{ id: string }> }): Promise<Response> {
  const config = loadConfig();
  const handler = createProtectedDownloadHandler({
    db: await getServerDb(),
    clock: systemClock,
    blob: selectBlobStore({ nodeEnv: config.nodeEnv, account: config.blob.account, container: config.blob.container }),
  });
  return handler(request, (await context.params).id);
}
