import { headers } from "next/headers";

import { RETURN_PATH_HEADER, withReturnPath } from "./return-path";

// This is a navigation destination only. It never supplies account identity,
// authorizes a request, or replays an action after sign-in.
export async function signInPath(): Promise<string> {
  return withReturnPath("/signin", (await headers()).get(RETURN_PATH_HEADER) ?? undefined);
}
