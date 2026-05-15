import { describe, expect, it } from "vitest";
import {
  SCHEDULE_FIELDS,
  buildScheduleResponse,
  normalizeSheetValues,
  parseScheduleQuery,
  type SheetCell,
} from "../lib/schedule";

const HEADER = [...SCHEDULE_FIELDS];

function row(values: Partial<Record<(typeof SCHEDULE_FIELDS)[number], string>>) {
  const defaults: Record<(typeof SCHEDULE_FIELDS)[number], string> = {
    collected_at: "2026-05-15T07:00:00+09:00",
    source: "kbsn",
    channel: "KBS N SPORTS",
    broadcast_date: "20260515",
    real_date: "20260515",
    start_time: "13:00",
    start_datetime_kst: "2026-05-15T13:00:00+09:00",
    title: "2026 신한 SOL KBO리그",
    subtitle: "NC:롯데",
    full_title: "2026 신한 SOL KBO리그 - NC:롯데",
    is_live: "Y",
    is_first_run: "N",
    is_rerun: "N",
    is_recorded: "N",
    is_hd: "Y",
    has_caption: "N",
    has_sign_language: "N",
    has_audio_description: "N",
    age_rating: "",
    source_id: "kbsn-001",
    source_url: "https://example.com/kbs",
  };

  return SCHEDULE_FIELDS.map((field) => values[field] ?? defaults[field]);
}

describe("normalizeSheetValues", () => {
  it("시트 행을 ScheduleItem으로 정규화하고 boolean 값을 변환한다", () => {
    const items = normalizeSheetValues([HEADER, row({})]);

    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      source: "kbsn",
      isLive: true,
      isFirstRun: false,
      isHd: true,
      fullTitle: "2026 신한 SOL KBO리그 - NC:롯데",
    });
  });

  it("빈 시트는 빈 배열로 처리한다", () => {
    expect(normalizeSheetValues([])).toEqual([]);
  });

  it("필수 컬럼이 없으면 오류를 낸다", () => {
    const values: SheetCell[][] = [
      HEADER.filter((field) => field !== "start_datetime_kst"),
      row({}),
    ];

    expect(() => normalizeSheetValues(values)).toThrow("시트 필수 컬럼");
  });

  it("잘못된 방송 날짜는 오류를 낸다", () => {
    expect(() =>
      normalizeSheetValues([HEADER, row({ broadcast_date: "2026-05-15" })]),
    ).toThrow("broadcast_date");
  });
});

describe("parseScheduleQuery", () => {
  it("기본 쿼리를 파싱한다", () => {
    const query = parseScheduleQuery(
      new URLSearchParams("date=20260515&channel=kbsn&q=야구"),
    );

    expect(query).toEqual({
      date: "20260515",
      channel: "kbsn",
      q: "야구",
    });
  });

  it("잘못된 날짜 형식을 거부한다", () => {
    expect(() => parseScheduleQuery(new URLSearchParams("date=2026-05-15"))).toThrow(
      "YYYYMMDD",
    );
  });
});

describe("buildScheduleResponse", () => {
  const items = normalizeSheetValues([
    HEADER,
    row({
      source_id: "kbsn-1300",
      start_time: "13:00",
      start_datetime_kst: "2026-05-15T13:00:00+09:00",
      title: "야구 프리뷰",
      full_title: "야구 프리뷰",
      is_live: "N",
      is_recorded: "Y",
    }),
    row({
      source_id: "kbsn-1400",
      start_time: "14:00",
      start_datetime_kst: "2026-05-15T14:00:00+09:00",
      title: "2026 신한 SOL KBO리그",
      full_title: "2026 신한 SOL KBO리그",
      is_live: "Y",
    }),
    row({
      source: "mbcplus",
      channel: "MBC SPORTS+",
      source_id: "mbc-1330",
      start_time: "13:30",
      start_datetime_kst: "2026-05-15T13:30:00+09:00",
      title: "메이저리그 투나잇",
      full_title: "메이저리그 투나잇",
      is_live: "N",
    }),
  ]);

  it("채널과 검색어로 편성 목록을 필터링한다", () => {
    const response = buildScheduleResponse(
      items,
      { date: "20260515", channel: "kbsn", q: "kbo" },
      new Date("2026-05-15T13:20:00+09:00"),
    );

    expect(response.items).toHaveLength(1);
    expect(response.items[0].sourceId).toBe("kbsn-1400");
    expect(response.summary.total).toBe(1);
  });

  it("현재와 다음 방송을 채널별로 계산한다", () => {
    const response = buildScheduleResponse(
      items,
      { date: "20260515", channel: "all", q: "" },
      new Date("2026-05-15T13:20:00+09:00"),
    );

    expect(response.current.map((item) => item.sourceId)).toEqual(["kbsn-1300"]);
    expect(response.next.map((item) => item.sourceId)).toEqual([
      "kbsn-1400",
      "mbc-1330",
    ]);
  });
});
