import { unstable_cache } from "next/cache";
import { type NextRequest, NextResponse } from "next/server";
import { readScheduleRows } from "@/lib/googleSheets";
import {
  buildScheduleResponse,
  parseScheduleQuery,
  ScheduleDataError,
  ScheduleQueryError,
} from "@/lib/schedule";

export const runtime = "nodejs";
export const revalidate = 600;

const getCachedScheduleRows = unstable_cache(
  async () => readScheduleRows(),
  ["google-sheets-schedule-v1"],
  {
    revalidate: 600,
  },
);

export async function GET(request: NextRequest) {
  try {
    const query = parseScheduleQuery(request.nextUrl.searchParams);
    const rows = await getCachedScheduleRows();
    const payload = buildScheduleResponse(rows, query);

    return NextResponse.json(payload, {
      headers: {
        "Cache-Control": "s-maxage=600, stale-while-revalidate=60",
      },
    });
  } catch (error) {
    if (error instanceof ScheduleQueryError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    if (error instanceof ScheduleDataError) {
      return NextResponse.json({ error: error.message }, { status: 502 });
    }

    const message =
      error instanceof Error
        ? error.message
        : "편성표를 불러오는 중 오류가 발생했습니다.";

    return NextResponse.json({ error: message }, { status: 500 });
  }
}
