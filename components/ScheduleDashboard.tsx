"use client";

import {
  CalendarDays,
  Clock3,
  Loader2,
  Radio,
  RefreshCw,
  Search,
  Signal,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import {
  type ChannelFilter,
  type ScheduleItem,
  type ScheduleResponse,
  inputDateToYmd,
  todayKstYmd,
  ymdToInputDate,
} from "@/lib/schedule";

type LoadState = "idle" | "loading" | "ready" | "error";

const CHANNEL_OPTIONS: Array<{ value: ChannelFilter; label: string }> = [
  { value: "all", label: "전체" },
  { value: "kbsn", label: "KBS N SPORTS" },
  { value: "mbcplus", label: "MBC SPORTS+" },
];

export function ScheduleDashboard() {
  const [date, setDate] = useState(() => todayKstYmd());
  const [channel, setChannel] = useState<ChannelFilter>("all");
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [status, setStatus] = useState<LoadState>("idle");
  const [data, setData] = useState<ScheduleResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(query);
    }, 240);

    return () => window.clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams({
      date,
      channel,
    });

    if (debouncedQuery.trim()) {
      params.set("q", debouncedQuery.trim());
    }

    window.queueMicrotask(() => {
      if (!controller.signal.aborted) {
        setStatus("loading");
        setError(null);
      }
    });

    fetch(`/api/schedule?${params.toString()}`, {
      signal: controller.signal,
      headers: {
        Accept: "application/json",
      },
    })
      .then(async (response) => {
        const payload = await response.json();
        if (!response.ok) {
          throw new Error(payload.error || "편성표를 불러오지 못했습니다.");
        }
        return payload as ScheduleResponse;
      })
      .then((payload) => {
        setData(payload);
        setStatus("ready");
      })
      .catch((fetchError) => {
        if (controller.signal.aborted) {
          return;
        }
        setError(
          fetchError instanceof Error
            ? fetchError.message
            : "편성표를 불러오지 못했습니다.",
        );
        setStatus("error");
      });

    return () => controller.abort();
  }, [channel, date, debouncedQuery]);

  const dateLabel = useMemo(() => formatDateLabel(date), [date]);
  const collectedLabel = data?.collectedAt
    ? formatDateTime(data.collectedAt)
    : "수집 정보 없음";

  return (
    <main className="min-h-screen">
      <section className="border-b border-stone-200 bg-white/82">
        <div className="mx-auto flex w-full max-w-7xl flex-col gap-6 px-4 py-6 sm:px-6 lg:px-8">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
            <div className="space-y-2">
              <div className="flex items-center gap-2 text-sm font-semibold text-emerald-700">
                <Signal className="h-4 w-4" aria-hidden="true" />
                KBS/MBC SPORTS
              </div>
              <div>
                <h1 className="text-3xl font-semibold tracking-normal text-stone-950 sm:text-4xl">
                  편성표 대시보드
                </h1>
                <p className="mt-2 text-sm text-stone-600">
                  {dateLabel} · {collectedLabel}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                setDate(todayKstYmd());
                setChannel("all");
                setQuery("");
              }}
              className="inline-flex h-11 items-center justify-center gap-2 rounded-md border border-stone-300 bg-white px-4 text-sm font-semibold text-stone-800 shadow-sm transition hover:border-emerald-500 hover:text-emerald-700"
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              오늘 보기
            </button>
          </div>

          <div className="grid gap-3 lg:grid-cols-[11rem_1fr_minmax(14rem,22rem)]">
            <label className="flex h-12 items-center gap-2 rounded-md border border-stone-300 bg-white px-3 shadow-sm">
              <CalendarDays className="h-4 w-4 text-stone-500" aria-hidden="true" />
              <input
                type="date"
                value={ymdToInputDate(date)}
                onChange={(event) => setDate(inputDateToYmd(event.target.value))}
                className="min-w-0 flex-1 bg-transparent text-sm font-semibold text-stone-900 outline-none"
                aria-label="날짜"
              />
            </label>

            <div className="grid grid-cols-3 rounded-md border border-stone-300 bg-stone-100 p-1 shadow-sm">
              {CHANNEL_OPTIONS.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => setChannel(option.value)}
                  className={`h-10 rounded-sm px-2 text-sm font-semibold transition ${
                    channel === option.value
                      ? "bg-white text-emerald-700 shadow-sm"
                      : "text-stone-600 hover:text-stone-950"
                  }`}
                >
                  {option.label}
                </button>
              ))}
            </div>

            <label className="flex h-12 items-center gap-2 rounded-md border border-stone-300 bg-white px-3 shadow-sm">
              <Search className="h-4 w-4 text-stone-500" aria-hidden="true" />
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="프로그램 검색"
                className="min-w-0 flex-1 bg-transparent text-sm text-stone-900 outline-none placeholder:text-stone-400"
                aria-label="검색"
              />
            </label>
          </div>
        </div>
      </section>

      <section className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
        {status === "error" ? (
          <ErrorState message={error || "편성표를 불러오지 못했습니다."} />
        ) : (
          <div className="grid gap-6 xl:grid-cols-[22rem_1fr]">
            <aside className="space-y-4">
              <SummaryPanel data={data} loading={status === "loading"} />
              <StatusPanel
                title="현재 방송"
                icon={<Radio className="h-4 w-4" aria-hidden="true" />}
                items={data?.current || []}
                emptyText="현재 방송 정보가 없습니다."
                accent="emerald"
              />
              <StatusPanel
                title="다음 방송"
                icon={<Clock3 className="h-4 w-4" aria-hidden="true" />}
                items={data?.next || []}
                emptyText="예정 방송 정보가 없습니다."
                accent="blue"
              />
            </aside>

            <section className="space-y-3">
              <div className="flex min-h-10 items-center justify-between gap-3">
                <h2 className="text-lg font-semibold text-stone-950">시간순 편성</h2>
                {status === "loading" ? (
                  <span className="inline-flex items-center gap-2 text-sm font-medium text-stone-500">
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    불러오는 중
                  </span>
                ) : (
                  <span className="text-sm font-medium text-stone-500">
                    {data?.items.length || 0}건
                  </span>
                )}
              </div>

              {data && data.items.length > 0 ? (
                <div className="space-y-2">
                  {data.items.map((item) => (
                    <ScheduleRow key={`${item.sourceId}-${item.startDateTimeKst}`} item={item} />
                  ))}
                </div>
              ) : (
                <EmptyState loading={status === "loading"} />
              )}
            </section>
          </div>
        )}
      </section>
    </main>
  );
}

function SummaryPanel({
  data,
  loading,
}: {
  data: ScheduleResponse | null;
  loading: boolean;
}) {
  const summary = data?.summary;

  return (
    <div className="rounded-md border border-stone-200 bg-white p-4 shadow-sm">
      <div className="mb-4 flex items-center justify-between">
        <h2 className="text-base font-semibold text-stone-950">요약</h2>
        {loading ? (
          <Loader2 className="h-4 w-4 animate-spin text-stone-400" aria-hidden="true" />
        ) : null}
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Metric label="전체" value={summary?.total ?? 0} tone="stone" />
        <Metric label="생중계" value={summary?.live ?? 0} tone="emerald" />
        <Metric label="본방" value={summary?.firstRun ?? 0} tone="blue" />
        <Metric label="녹화" value={summary?.recorded ?? 0} tone="amber" />
      </div>
      <div className="mt-4 space-y-2">
        {(summary?.channels || []).map((channel) => (
          <div
            key={channel.source}
            className="flex items-center justify-between rounded-md bg-stone-50 px-3 py-2 text-sm"
          >
            <span className="font-medium text-stone-700">{channel.channel}</span>
            <span className="font-semibold text-stone-950">{channel.count}건</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function Metric({
  label,
  value,
  tone,
}: {
  label: string;
  value: number;
  tone: "stone" | "emerald" | "blue" | "amber";
}) {
  const toneClass = {
    stone: "bg-stone-100 text-stone-900",
    emerald: "bg-emerald-50 text-emerald-800",
    blue: "bg-blue-50 text-blue-800",
    amber: "bg-amber-50 text-amber-900",
  }[tone];

  return (
    <div className={`rounded-md px-3 py-3 ${toneClass}`}>
      <div className="text-xs font-semibold">{label}</div>
      <div className="mt-1 text-2xl font-semibold">{value}</div>
    </div>
  );
}

function StatusPanel({
  title,
  icon,
  items,
  emptyText,
  accent,
}: {
  title: string;
  icon: React.ReactNode;
  items: ScheduleItem[];
  emptyText: string;
  accent: "emerald" | "blue";
}) {
  const accentClass =
    accent === "emerald"
      ? "border-emerald-200 bg-emerald-50 text-emerald-800"
      : "border-blue-200 bg-blue-50 text-blue-800";

  return (
    <div className="rounded-md border border-stone-200 bg-white p-4 shadow-sm">
      <div className="mb-3 flex items-center gap-2">
        <span className={`inline-flex h-8 w-8 items-center justify-center rounded-md border ${accentClass}`}>
          {icon}
        </span>
        <h2 className="text-base font-semibold text-stone-950">{title}</h2>
      </div>
      {items.length > 0 ? (
        <div className="space-y-2">
          {items.map((item) => (
            <CompactSchedule key={`${title}-${item.sourceId}`} item={item} />
          ))}
        </div>
      ) : (
        <p className="rounded-md bg-stone-50 px-3 py-3 text-sm text-stone-500">
          {emptyText}
        </p>
      )}
    </div>
  );
}

function CompactSchedule({ item }: { item: ScheduleItem }) {
  return (
    <div className="rounded-md border border-stone-200 bg-white px-3 py-3">
      <div className="flex items-center justify-between gap-3 text-xs font-semibold text-stone-500">
        <span>{item.channel}</span>
        <span>{formatTimeRange(item)}</span>
      </div>
      <div className="mt-2 text-sm font-semibold leading-5 text-stone-950">
        {item.fullTitle}
      </div>
    </div>
  );
}

function ScheduleRow({ item }: { item: ScheduleItem }) {
  return (
    <article className="rounded-md border border-stone-200 bg-white px-4 py-4 shadow-sm transition hover:border-emerald-200">
      <div className="grid gap-3 sm:grid-cols-[7rem_1fr]">
        <div className="flex sm:block">
          <div className="min-w-24 text-sm font-semibold text-stone-950">
            {formatTimeRange(item)}
          </div>
          <div className="ml-3 text-xs font-semibold text-stone-500 sm:ml-0 sm:mt-2">
            {item.channel}
          </div>
        </div>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="min-w-0 break-words text-base font-semibold leading-6 text-stone-950">
              {item.title}
            </h3>
            <Badges item={item} />
          </div>
          {item.subtitle ? (
            <p className="mt-1 break-words text-sm leading-6 text-stone-600">
              {item.subtitle}
            </p>
          ) : null}
        </div>
      </div>
    </article>
  );
}

function Badges({ item }: { item: ScheduleItem }) {
  const badges = [
    item.isLive ? { label: "LIVE", className: "bg-red-50 text-red-700" } : null,
    item.isFirstRun ? { label: "본방", className: "bg-blue-50 text-blue-700" } : null,
    item.isRerun ? { label: "재방", className: "bg-stone-100 text-stone-700" } : null,
    item.isRecorded ? { label: "녹화", className: "bg-amber-50 text-amber-800" } : null,
    item.isHd ? { label: "HD", className: "bg-indigo-50 text-indigo-700" } : null,
    item.hasCaption ? { label: "자막", className: "bg-emerald-50 text-emerald-700" } : null,
    item.ageRating ? { label: `${item.ageRating}+`, className: "bg-stone-100 text-stone-700" } : null,
  ].filter(Boolean) as Array<{ label: string; className: string }>;

  return (
    <div className="flex flex-wrap gap-1">
      {badges.map((badge) => (
        <span
          key={badge.label}
          className={`rounded-sm px-1.5 py-0.5 text-xs font-semibold ${badge.className}`}
        >
          {badge.label}
        </span>
      ))}
    </div>
  );
}

function ErrorState({ message }: { message: string }) {
  return (
    <div className="rounded-md border border-red-200 bg-red-50 px-4 py-5 text-sm font-medium text-red-800">
      {message}
    </div>
  );
}

function EmptyState({ loading }: { loading: boolean }) {
  return (
    <div className="rounded-md border border-dashed border-stone-300 bg-white px-4 py-12 text-center text-sm text-stone-500">
      {loading ? "편성표를 불러오는 중입니다." : "표시할 편성이 없습니다."}
    </div>
  );
}

function formatTimeRange(item: ScheduleItem): string {
  const start = item.startTime || formatTime(item.startDateTimeKst);
  const end = item.endDateTimeKst ? formatTime(item.endDateTimeKst) : "";
  return end ? `${start} - ${end}` : start;
}

function formatTime(value: string): string {
  return new Intl.DateTimeFormat("ko-KR", {
    timeZone: "Asia/Seoul",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(value));
}

function formatDateTime(value: string): string {
  return new Intl.DateTimeFormat("ko-KR", {
    timeZone: "Asia/Seoul",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(value));
}

function formatDateLabel(ymd: string): string {
  if (ymd.length !== 8) {
    return ymd;
  }

  const date = new Date(
    Number(ymd.slice(0, 4)),
    Number(ymd.slice(4, 6)) - 1,
    Number(ymd.slice(6, 8)),
  );

  return new Intl.DateTimeFormat("ko-KR", {
    year: "numeric",
    month: "long",
    day: "numeric",
    weekday: "short",
  }).format(date);
}
