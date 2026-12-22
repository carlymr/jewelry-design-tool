// Shared handling for structured-output responses from the AI routes.

// Claude Opus 5.6 and Sonnet 5.6 can end a structured-output response with
// this stop reason (HTTP 200) when the output never matched the schema. The
// content may be empty or cut short, so it must be discarded, not parsed.
// The installed SDK's StopReason type predates it, hence the string compare.
export function schemaFailed(response: { stop_reason: string | null }): boolean {
  return response.stop_reason === "schema_enforcement_failed";
}

export const UNPARSED_RESULT_ERROR =
  "Could not parse a structured result from the model — try again.";
