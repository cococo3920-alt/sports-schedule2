export const KST_TIME_ZONE = "Asia/Seoul";

export const SCHEDULE_FIELDS = [
  "collected_at",
  "source",
  "channel",
  "broadcast_date",
  "real_date",
  "start_time",
  "start_datetime_kst",
  "title",
  "subtitle",
  "full_title",
  "is_live",
  "is_first_run",
  "is_rerun",
  "is_recorded",
  "is_hd",
  "has_caption",
  "has_sign_language",
  "has_audio_description",
  "age_rating",
  "source_id",
  "source_url",
] as const;

export const REQUIRED_SCHEDULE_FIELDS = [
  "source",
  "channel",
  "broadcast_date",
  "start_time",
  "start_datetime_kst",
  "title",
  "full_title",
] as const;

export const CHANNEL_FILTERS = ["all", "kbsn", "mbcplus"] as const;

export type ScheduleField = (typeof SCHEDULE_FIELDS)[number];
export type ChannelFilter = (typeof CHANNEL_FILTERS)[number];
export type SheetCell = string | number | boolean | null | undefined;
export type RawScheduleRow = Record<ScheduleField, string>;

export interface ScheduleItem {
  collectedAt: string;
  source: string;
  channel: string;
  broadcastDate: string;
  realDate: string;
  startTime: string;
  startDateTimeKst: string;
  startTimestamp: number;
  endDateTimeKst: string | null;
  endTimestamp: number | null;
  title: string;
  subtitle: string;
  fullTitle: string;
  isLive: boolean;
  isFirstRun: boolean;
  isRerun: boolean;
  isRecorded: boolean;
  isHd: boolean;
  hasCaption: boolean;
  hasSignLanguage: boolean;
  hasAudioDescription: boolean;
  ageRating: string;
  sourceId: string;
  sourceUrl: string;
}

export interface ScheduleQuery {
  date: string;
  channel: ChannelFilter;
  q: string;
}

export interface ChannelSummary {
  source: string;
  channel: string;
  count: number;
}

export interface ScheduleSummary {
  total: number;
  live: number;
  firstRun: number;
  rerun: number;
  recorded: number;
  channels: ChannelSummary[];
}

export interface ScheduleResponse {
  date: string;
  channel: ChannelFilter;
  query: string;
  generatedAt: string;
  collectedAt: string | null;
  current: ScheduleItem[];
  next: ScheduleItem[];
  summary: ScheduleSummary;
  items: ScheduleItem[];
}

export class ScheduleDataError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ScheduleDataError";
  }
}

export class ScheduleQueryError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ScheduleQueryError";
  }
}

const KST_DATE_FORMATTER = new Intl.DateTimeFormat("en-CA", {
  timeZone: KST_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

export function todayKstYmd(now = new Date()): string {
  return KST_DATE_FORMATTER.format(now).replaceAll("-", "");
}

export function ymdToInputDate(ymd: string): string {
  if (!isYmd(ymd)) {
    return "";
  }

  return `${ymd.slice(0, 4)}-${ymd.slice(4, 6)}-${ymd.slice(6, 8)}`;
}

export function inputDateToYmd(value: string): string {
  return value.replaceAll("-", "");
}

export function isYmd(value: string): boolean {
  if (!/^\d{8}$/.test(value)) {
    return false;
  }

  const year = Number(value.slice(0, 4));
  const month = Number(value.slice(4, 6));
  const day = Number(value.slice(6, 8));
  const date = new Date(Date.UTC(year, month - 1, day));

  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

export function parseScheduleQuery(params: URLSearchParams): ScheduleQuery {
  const rawDate = (params.get("date") || todayKstYmd()).trim();
  if (!isYmd(rawDate)) {
    throw new ScheduleQueryError("date는 YYYYMMDD 형식의 유효한 날짜여야 합니다.");
  }

  const channel = (params.get("channel") || "all").trim();
  if (!isChannelFilter(channel)) {
    throw new ScheduleQueryError("channel은 all, kbsn, mbcplus 중 하나여야 합니다.");
  }

  return {
    date: rawDate,
    channel,
    q: normalizeQuery(params.get("q") || ""),
  };
}

export function normalizeSheetValues(values: SheetCell[][]): ScheduleItem[] {
  if (values.length === 0) {
    return [];
  }

  const header = values[0].map(cellToString);
  const headerIndex = new Map<string, number>();
  header.forEach((field, index) => {
    if (field) {
      headerIndex.set(field, index);
    }
  });

  const missingFields = REQUIRED_SCHEDULE_FIELDS.filter(
    (field) => !headerIndex.has(field),
  );
  if (missingFields.length > 0) {
    throw new ScheduleDataError(
      `시트 필수 컬럼이 없습니다: ${missingFields.join(", ")}`,
    );
  }

  const items = values
    .slice(1)
    .map((row, rowIndex) => {
      if (row.every((cell) => cellToString(cell) === "")) {
        return null;
      }

      return normalizeRawRow(readRowByHeader(row, headerIndex), rowIndex + 2);
    })
    .filter((item): item is ScheduleItem => item !== null);

  return attachEndTimes(sortScheduleItems(items));
}

export function buildScheduleResponse(
  allItems: ScheduleItem[],
  query: ScheduleQuery,
  now = new Date(),
): ScheduleResponse {
  const timestamp = now.getTime();
  const itemsForDate = attachEndTimes(
    sortScheduleItems(allItems.filter((item) => item.broadcastDate === query.date)),
  );
  const channelItems =
    query.channel === "all"
      ? itemsForDate
      : itemsForDate.filter((item) => item.source === query.channel);
  const visibleItems = query.q
    ? channelItems.filter((item) => matchesQuery(item, query.q))
    : channelItems;

  return {
    date: query.date,
    channel: query.channel,
    query: query.q,
    generatedAt: now.toISOString(),
    collectedAt: latestCollectedAt(channelItems),
    current:
      query.date === todayKstYmd(now)
        ? findCurrentByChannel(channelItems, timestamp)
        : [],
    next: findNextByChannel(channelItems, timestamp),
    summary: summarizeSchedule(visibleItems),
    items: visibleItems,
  };
}

export function sortScheduleItems(items: ScheduleItem[]): ScheduleItem[] {
  return [...items].sort(
    (a, b) =>
      a.broadcastDate.localeCompare(b.broadcastDate) ||
      a.source.localeCompare(b.source) ||
      a.startTimestamp - b.startTimestamp ||
      a.sourceId.localeCompare(b.sourceId),
  );
}

function readRowByHeader(
  row: SheetCell[],
  headerIndex: Map<string, number>,
): RawScheduleRow {
  return Object.fromEntries(
    SCHEDULE_FIELDS.map((field) => [
      field,
      cellToString(row[headerIndex.get(field) ?? -1]),
    ]),
  ) as RawScheduleRow;
}

function normalizeRawRow(row: RawScheduleRow, rowNumber: number): ScheduleItem {
  for (const field of REQUIRED_SCHEDULE_FIELDS) {
    if (!row[field]) {
      throw new ScheduleDataError(`${rowNumber}행의 ${field} 값이 비어 있습니다.`);
    }
  }

  if (!isYmd(row.broadcast_date)) {
    throw new ScheduleDataError(
      `${rowNumber}행의 broadcast_date 값이 올바르지 않습니다.`,
    );
  }

  if (row.real_date && !isYmd(row.real_date)) {
    throw new ScheduleDataError(`${rowNumber}행의 real_date 값이 올바르지 않습니다.`);
  }

  const startTimestamp = Date.parse(row.start_datetime_kst);
  if (Number.isNaN(startTimestamp)) {
    throw new ScheduleDataError(
      `${rowNumber}행의 start_datetime_kst 값이 올바르지 않습니다.`,
    );
  }

  return {
    collectedAt: row.collected_at,
    source: row.source,
    channel: row.channel,
    broadcastDate: row.broadcast_date,
    realDate: row.real_date || row.broadcast_date,
    startTime: row.start_time,
    startDateTimeKst: row.start_datetime_kst,
    startTimestamp,
    endDateTimeKst: null,
    endTimestamp: null,
    title: row.title,
    subtitle: row.subtitle,
    fullTitle: row.full_title || [row.title, row.subtitle].filter(Boolean).join(" - "),
    isLive: toBoolean(row.is_live),
    isFirstRun: toBoolean(row.is_first_run),
    isRerun: toBoolean(row.is_rerun),
    isRecorded: toBoolean(row.is_recorded),
    isHd: toBoolean(row.is_hd),
    hasCaption: toBoolean(row.has_caption),
    hasSignLanguage: toBoolean(row.has_sign_language),
    hasAudioDescription: toBoolean(row.has_audio_description),
    ageRating: row.age_rating,
    sourceId: row.source_id,
    sourceUrl: row.source_url,
  };
}

function attachEndTimes(items: ScheduleItem[]): ScheduleItem[] {
  const bySource = new Map<string, ScheduleItem[]>();
  const clones = items.map((item) => ({
    ...item,
    endDateTimeKst: null,
    endTimestamp: null,
  }));

  for (const item of clones) {
    const key = `${item.broadcastDate}:${item.source}`;
    bySource.set(key, [...(bySource.get(key) || []), item]);
  }

  for (const group of bySource.values()) {
    group.sort((a, b) => a.startTimestamp - b.startTimestamp);
    group.forEach((item, index) => {
      const next = group[index + 1];
      item.endDateTimeKst = next?.startDateTimeKst ?? null;
      item.endTimestamp = next?.startTimestamp ?? null;
    });
  }

  return sortScheduleItems(clones);
}

function findCurrentByChannel(items: ScheduleItem[], nowTimestamp: number): ScheduleItem[] {
  return [...groupBySource(items).values()]
    .map((group) =>
      group.find(
        (item) =>
          item.startTimestamp <= nowTimestamp &&
          (item.endTimestamp === null || nowTimestamp < item.endTimestamp),
      ),
    )
    .filter((item): item is ScheduleItem => Boolean(item));
}

function findNextByChannel(items: ScheduleItem[], nowTimestamp: number): ScheduleItem[] {
  return [...groupBySource(items).values()]
    .map((group) => group.find((item) => item.startTimestamp > nowTimestamp))
    .filter((item): item is ScheduleItem => Boolean(item));
}

function groupBySource(items: ScheduleItem[]): Map<string, ScheduleItem[]> {
  const groups = new Map<string, ScheduleItem[]>();
  for (const item of sortScheduleItems(items)) {
    groups.set(item.source, [...(groups.get(item.source) || []), item]);
  }
  return groups;
}

function summarizeSchedule(items: ScheduleItem[]): ScheduleSummary {
  const channels = new Map<string, ChannelSummary>();

  for (const item of items) {
    const key = `${item.source}:${item.channel}`;
    const current = channels.get(key) || {
      source: item.source,
      channel: item.channel,
      count: 0,
    };
    current.count += 1;
    channels.set(key, current);
  }

  return {
    total: items.length,
    live: items.filter((item) => item.isLive).length,
    firstRun: items.filter((item) => item.isFirstRun).length,
    rerun: items.filter((item) => item.isRerun).length,
    recorded: items.filter((item) => item.isRecorded).length,
    channels: [...channels.values()].sort((a, b) => a.source.localeCompare(b.source)),
  };
}

function latestCollectedAt(items: ScheduleItem[]): string | null {
  const collected = items
    .map((item) => item.collectedAt)
    .filter(Boolean)
    .sort((a, b) => Date.parse(b) - Date.parse(a));

  return collected[0] || null;
}

function matchesQuery(item: ScheduleItem, query: string): boolean {
  const haystack = [
    item.channel,
    item.title,
    item.subtitle,
    item.fullTitle,
    item.ageRating,
  ]
    .join(" ")
    .toLocaleLowerCase("ko-KR");

  return haystack.includes(query);
}

function normalizeQuery(value: string): string {
  return value.trim().toLocaleLowerCase("ko-KR");
}

function isChannelFilter(value: string): value is ChannelFilter {
  return CHANNEL_FILTERS.includes(value as ChannelFilter);
}

function toBoolean(value: string): boolean {
  return ["Y", "YES", "TRUE", "1"].includes(value.trim().toUpperCase());
}

function cellToString(value: SheetCell): string {
  if (value === null || value === undefined) {
    return "";
  }

  return String(value).trim();
}
