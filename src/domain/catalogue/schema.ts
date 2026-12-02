// E03-S11 — Connector catalogue schema.
//
// The catalogue is a set of DATA FILES authored by the operator (design §7:
// `catalogue/connectors/<id>.yaml`; "Adding an entry = a PR + deploy; no code
// change"). This module is the zod schema for ONE catalogue entry plus a safe
// (non-throwing) validator a boot loader uses to reject bad entries at startup.
//
// Pure domain module (CLAUDE.md / conventions: `src/domain/**` has no React, no DB,
// no fetch, no process.env, no Date.now). Validating an entry is a pure function of
// its input. Keys are snake_case because they mirror the YAML files' native keys.

import { z } from "zod";

// The auth-detail block an entry carries (design §7). Its fields vary by kind:
//   - oauth2:        authorize_url / token_url / scopes
//   - api_key|basic: a header template
//   - provider_mcp:  none (Warthog self-registers via CIMD → an empty object is valid)
// Every field is optional so each kind supplies only the ones it needs; `scopes`,
// when present, must be a list of strings.
const authDetailsSchema = z.object({
  authorize_url: z.string().optional(),
  token_url: z.string().optional(),
  scopes: z.array(z.string()).optional(),
  header: z.string().optional(),
});

// An optional request descriptor used to verify a connection works: a path
// (relative to `base_url`) and an optional HTTP method.
const verifySchema = z.object({
  path: z.string().min(1),
  method: z.string().optional(),
});

// A curated tool exposed for the connector — at least a name.
const curatedToolSchema = z.object({
  name: z.string().min(1),
});

// A provider-hosted tool's name, as the provider declares it. Discovery refuses any
// other shape, so a catalogue list naming one could never match a real tool.
export const PROVIDER_TOOL_NAME = /^[a-zA-Z0-9_.-]{1,100}$/;

const providerToolNames = z
  .array(z.string().regex(PROVIDER_TOOL_NAME))
  .max(200)
  .refine((names) => new Set(names).size === names.length, "Tool names must be unique");

// Settings for a provider-hosted (provider_mcp) entry (provider-mcp-client ADR
// amendment, 2 December 2026). Strict: a mistyped key is refused at boot rather than
// silently dropped, because a dropped allowlist would quietly offer every tool.
//   - protocol: pin the MCP protocol version (absent = today's legacy negotiation).
//   - sign_in:  "none" connects without any sign-in (absent = OAuth, as today).
//   - tools:    the only provider tools Warthog offers or calls for this entry.
//   - reads:    the tools Warthog's catalogue authors have checked only read; each
//               counts as a read only if the provider also marks it read-only.
const providerMcpSettingsSchema = z.strictObject({
  protocol: z.enum(["2026-07-28"]).optional(),
  sign_in: z.enum(["oauth", "none"]).optional(),
  tools: providerToolNames.optional(),
  reads: providerToolNames.optional(),
});

// The zod schema for one catalogue entry (a connector). Exported so a boot loader
// (a later task) can validate every data file against it.
export const catalogueEntrySchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  aliases: z.array(z.string()),
  category: z.string().min(1),
  auth_kind: z.enum(["oauth2", "api_key", "basic", "provider_mcp"]),
  // The general request tool's paths are relative to `base_url` and the host can't
  // be overridden, so it must be a real URL.
  base_url: z.url(),
  auth: authDetailsSchema,
  instructions: z.string().optional(),
  verify: verifySchema.optional(),
  curated_tools: z.array(curatedToolSchema).optional(),
  google_early_access: z.boolean().optional(),
  // The service can send a message on a plain GET (e.g. ntfy's /<topic>/publish?message=),
  // so its general request tool treats EVERY request as a change (read-side protection).
  get_is_change: z.boolean().optional(),
  provider_mcp: providerMcpSettingsSchema.optional(),
}).superRefine((entry, ctx) => {
  const settings = entry.provider_mcp;
  if (!settings) return;
  if (entry.auth_kind !== "provider_mcp") {
    ctx.addIssue({
      code: "custom",
      path: ["provider_mcp"],
      message: "Only a provider-hosted entry can carry provider_mcp settings",
    });
    return;
  }
  if (settings.sign_in === "none" && !settings.tools) {
    ctx.addIssue({
      code: "custom",
      path: ["provider_mcp", "tools"],
      message: "A service without sign-in must list the tools it offers",
    });
  }
  const allowed = settings.tools ? new Set(settings.tools) : undefined;
  if (settings.reads && (!allowed || settings.reads.some((name) => !allowed.has(name)))) {
    ctx.addIssue({
      code: "custom",
      path: ["provider_mcp", "reads"],
      message: "Every declared read must also be an allowed tool",
    });
  }
});

export type CatalogueEntry = z.infer<typeof catalogueEntrySchema>;

// The entry validator — a safe (non-throwing) wrapper over the schema. On a
// well-formed entry it returns the parsed value; on a malformed entry it returns
// FIELD-LEVEL errors (each issue's `path` names the offending field).
export function validateCatalogueEntry(
  input: unknown,
):
  | { ok: true; entry: CatalogueEntry }
  | { ok: false; issues: { path: (string | number)[]; message: string }[] } {
  const result = catalogueEntrySchema.safeParse(input);
  if (result.success) {
    return { ok: true, entry: result.data };
  }
  return {
    ok: false,
    issues: result.error.issues.map((issue) => ({
      path: issue.path.map((segment) =>
        typeof segment === "symbol" ? segment.toString() : segment,
      ),
      message: issue.message,
    })),
  };
}
