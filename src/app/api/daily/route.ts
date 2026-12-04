import { NextResponse } from "next/server";
import { getDaily } from "@/lib/daily-service";
import { todayUTC } from "@/lib/daily";

export const dynamic = "force-dynamic";

/** Today's 7 prompts. Answer keys are NEVER sent to the client. */
export async function GET() {
  try {
    const daily = await getDaily(todayUTC());
    return NextResponse.json({
      date: daily.date,
      mode: daily.mode,
      judgeEnabled: daily.judgeEnabled,
      bank: daily.bank,
      questions: daily.questions,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to build daily set";
    return NextResponse.json({ error: message }, { status: 503 });
  }
}
