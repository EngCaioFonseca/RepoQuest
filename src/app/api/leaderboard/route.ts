import { leaderboardRequestSchema } from "@/lib/contracts";
import { KnownApiError, errorJson, parseJsonBody } from "@/lib/server/api-error";
import { buildRepositoryLeaderboard } from "@/lib/server/leaderboard";
import { rejectIfNonJson, rejectIfUntrustedLocalRequest } from "@/lib/server/request-guard";

export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<Response> {
  const untrusted = rejectIfUntrustedLocalRequest(request);
  if (untrusted) return untrusted;
  const nonJson = rejectIfNonJson(request, "Leaderboard");
  if (nonJson) return nonJson;

  const input = await parseJsonBody(request, leaderboardRequestSchema, "Invalid leaderboard request payload.");
  if ("response" in input) return input.response;

  try {
    return Response.json(await buildRepositoryLeaderboard(input.data.repository));
  } catch (error) {
    if (error instanceof KnownApiError) return errorJson(error.code, error.message, error.status);
    return errorJson("leaderboard_failed", "Unexpected leaderboard failure.", 500);
  }
}
