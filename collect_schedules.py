from __future__ import annotations

import argparse
import csv
import json
import os
import sys
from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone
from html.parser import HTMLParser
from pathlib import Path
from typing import Iterable
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import Request, urlopen

try:
    from zoneinfo import ZoneInfo
    from zoneinfo import ZoneInfoNotFoundError
except ImportError:  # pragma: no cover - Python 3.8 or older fallback.
    ZoneInfo = None  # type: ignore[assignment]
    ZoneInfoNotFoundError = Exception  # type: ignore[assignment]


try:
    KST = ZoneInfo("Asia/Seoul") if ZoneInfo else timezone(timedelta(hours=9))
except ZoneInfoNotFoundError:
    KST = timezone(timedelta(hours=9))

KBS_CHANNEL = "KBS N SPORTS"
KBS_SOURCE = "kbsn"
KBS_URL = "https://www.kbsn.co.kr/schedule/?wdate={ymd}&bdcst_code=sports"

MBC_CHANNEL = "MBC SPORTS+"
MBC_SOURCE = "mbcplus"
MBC_URL = "https://www.mbcplus.com/web/schedule/jsonList.do"
MBC_REFERER = "https://www.mbcplus.com/web/schedule/list.do"

CSV_FIELDS = [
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
]
SCHEDULE_FIELDS = CSV_FIELDS

DEFAULT_SPREADSHEET_ID = "1L571Q-z14Qm1VBOqCzGQIJfb7CApkmsbEdBmhodH6u0"
DEFAULT_WORKSHEET = "sports_schedule"
DEFAULT_SERVICE_ACCOUNT = Path("service-account.json")
GOOGLE_SHEETS_SCOPES = ["https://www.googleapis.com/auth/spreadsheets"]


class ScheduleError(RuntimeError):
    """Raised when a schedule source cannot be collected or parsed."""


@dataclass
class ScheduleRow:
    collected_at: str
    source: str
    channel: str
    broadcast_date: str
    real_date: str
    start_time: str
    start_datetime_kst: str
    title: str
    subtitle: str
    full_title: str
    is_live: bool
    is_first_run: bool
    is_rerun: bool
    is_recorded: bool
    is_hd: bool
    has_caption: bool
    has_sign_language: bool
    has_audio_description: bool
    age_rating: str
    source_id: str
    source_url: str

    def to_csv_dict(self) -> dict[str, str]:
        return self.to_dict()

    def to_dict(self) -> dict[str, str]:
        row: dict[str, str] = {}
        for field in SCHEDULE_FIELDS:
            value = getattr(self, field)
            row[field] = bool_to_csv(value) if isinstance(value, bool) else str(value)
        return row


def bool_to_csv(value: bool) -> str:
    return "Y" if value else "N"


def clean_text(value: str) -> str:
    return " ".join(value.split())


def parse_ymd(value: str) -> date:
    try:
        return datetime.strptime(value, "%Y%m%d").date()
    except ValueError as exc:
        raise argparse.ArgumentTypeError(
            f"날짜는 YYYYMMDD 형식이어야 합니다: {value}"
        ) from exc


def ymd(value: date) -> str:
    return value.strftime("%Y%m%d")


def iso_kst(day: date, hhmm: str) -> str:
    hour, minute = map(int, hhmm.split(":"))
    return datetime(
        day.year,
        day.month,
        day.day,
        hour,
        minute,
        tzinfo=KST,
    ).isoformat(timespec="seconds")


def request_text(
    url: str,
    *,
    timeout: int,
    method: str = "GET",
    data: dict[str, str] | None = None,
    referer: str | None = None,
) -> str:
    body = urlencode(data).encode("utf-8") if data else None
    headers = {
        "User-Agent": (
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
            "AppleWebKit/537.36 (KHTML, like Gecko) "
            "Chrome/124.0 Safari/537.36"
        ),
        "Accept-Language": "ko-KR,ko;q=0.9,en-US;q=0.8,en;q=0.7",
    }
    if data:
        headers["Content-Type"] = "application/x-www-form-urlencoded; charset=UTF-8"
    if referer:
        headers["Referer"] = referer

    request = Request(url, data=body, headers=headers, method=method)
    try:
        with urlopen(request, timeout=timeout) as response:
            charset = response.headers.get_content_charset() or "utf-8"
            return response.read().decode(charset, errors="replace")
    except HTTPError as exc:
        raise ScheduleError(f"HTTP {exc.code}: {url}") from exc
    except URLError as exc:
        raise ScheduleError(f"요청 실패: {url} ({exc.reason})") from exc
    except TimeoutError as exc:
        raise ScheduleError(f"요청 시간 초과: {url}") from exc


class KBSScheduleHTMLParser(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.stack: list[dict[str, object]] = []
        self.rows: list[dict[str, object]] = []
        self.current: dict[str, object] | None = None

    def handle_starttag(
        self, tag: str, attrs: list[tuple[str, str | None]]
    ) -> None:
        attr_map = {key: value or "" for key, value in attrs}
        classes = set(attr_map.get("class", "").split())
        parent_in_schedule = bool(self.stack and self.stack[-1]["in_schedule"])
        starts_schedule = tag == "ul" and "schedule_list" in classes
        in_schedule = parent_in_schedule or starts_schedule

        capture: str | None = None
        starts_title = False

        if in_schedule and tag == "li" and self.current is None:
            self.current = {
                "time": [],
                "title": [],
                "episode": [],
                "is_live": False,
                "is_first_run": False,
                "is_recorded": False,
                "has_caption": False,
                "has_sign_language": False,
                "has_audio_description": False,
                "age_rating": "",
            }

        if self.current is not None:
            if tag == "div" and "title" in classes:
                starts_title = True

            if tag == "span":
                if "time" in classes:
                    capture = "time"
                elif "episode" in classes:
                    capture = "episode"

                if "pro_info_live" in classes:
                    self.current["is_live"] = True
                if "pro_info_on" in classes:
                    self.current["is_first_run"] = True
                if "pro_info_record" in classes:
                    self.current["is_recorded"] = True

                for cls in classes:
                    if cls in {"pro_info_7", "pro_info_12", "pro_info_15", "pro_info_19"}:
                        self.current["age_rating"] = cls.rsplit("_", 1)[1]

                if "icon_img" in classes and "caption" in classes:
                    self.current["has_caption"] = True
                if "icon_img" in classes and "defense" in classes:
                    self.current["has_sign_language"] = True
                if "icon_img" in classes and "view" in classes:
                    self.current["has_audio_description"] = True

        self.stack.append(
            {
                "tag": tag,
                "in_schedule": in_schedule,
                "capture": capture,
                "title": starts_title,
            }
        )

    def handle_data(self, data: str) -> None:
        if self.current is None:
            return

        text = clean_text(data)
        if not text:
            return

        capture = next(
            (
                item["capture"]
                for item in reversed(self.stack)
                if item.get("capture")
            ),
            None,
        )
        if capture == "time":
            self.current["time"].append(text)  # type: ignore[index,union-attr]
            return
        if capture == "episode":
            self.current["episode"].append(text)  # type: ignore[index,union-attr]
            return

        in_title = any(item.get("title") for item in self.stack)
        if in_title:
            self.current["title"].append(text)  # type: ignore[index,union-attr]

    def handle_endtag(self, tag: str) -> None:
        if tag == "li" and self.current is not None:
            self.rows.append(self.current)
            self.current = None

        for index in range(len(self.stack) - 1, -1, -1):
            if self.stack[index]["tag"] == tag:
                del self.stack[index:]
                break


def fetch_kbs_schedule(target_date: date, collected_at: str, timeout: int) -> list[ScheduleRow]:
    broadcast_date = ymd(target_date)
    source_url = KBS_URL.format(ymd=broadcast_date)
    html = request_text(source_url, timeout=timeout)

    parser = KBSScheduleHTMLParser()
    parser.feed(html)

    rows: list[ScheduleRow] = []
    real_date = target_date
    previous_minutes: int | None = None

    for index, item in enumerate(parser.rows, start=1):
        start_time = clean_text(" ".join(item["time"]))  # type: ignore[arg-type]
        title = clean_text(" ".join(item["title"]))  # type: ignore[arg-type]
        subtitle = clean_text(" ".join(item["episode"]))  # type: ignore[arg-type]

        if not start_time or not title:
            continue

        hour, minute = map(int, start_time.split(":"))
        current_minutes = hour * 60 + minute
        if previous_minutes is not None and current_minutes < previous_minutes:
            real_date += timedelta(days=1)
        previous_minutes = current_minutes

        full_title = title if not subtitle else f"{title} - {subtitle}"
        rows.append(
            ScheduleRow(
                collected_at=collected_at,
                source=KBS_SOURCE,
                channel=KBS_CHANNEL,
                broadcast_date=broadcast_date,
                real_date=ymd(real_date),
                start_time=start_time,
                start_datetime_kst=iso_kst(real_date, start_time),
                title=title,
                subtitle=subtitle,
                full_title=full_title,
                is_live=bool(item["is_live"]),
                is_first_run=bool(item["is_first_run"]),
                is_rerun=False,
                is_recorded=bool(item["is_recorded"]),
                is_hd=False,
                has_caption=bool(item["has_caption"]),
                has_sign_language=bool(item["has_sign_language"]),
                has_audio_description=bool(item["has_audio_description"]),
                age_rating=str(item["age_rating"]),
                source_id=f"kbsn-sports-{broadcast_date}-{index:03d}-{start_time.replace(':', '')}",
                source_url=source_url,
            )
        )

    if not rows:
        raise ScheduleError(f"KBS N 스포츠 편성표를 찾지 못했습니다: {source_url}")

    return rows


def mbc_age_rating(value: object) -> str:
    text = str(value or "").strip()
    if text == "0":
        return "ALL"
    return text


def mbc_time(value: object) -> str:
    text = str(value or "").strip().zfill(4)
    if len(text) != 4 or not text.isdigit():
        raise ScheduleError(f"MBC 시간 형식이 예상과 다릅니다: {value!r}")
    return f"{text[:2]}:{text[2:]}"


def fetch_mbc_schedule(target_date: date, collected_at: str, timeout: int) -> list[ScheduleRow]:
    broadcast_date = ymd(target_date)
    payload = {
        "brdYmd": broadcast_date,
        "categoryid": "5",
        "channelSeq": "2",
    }
    raw = request_text(
        MBC_URL,
        timeout=timeout,
        method="POST",
        data=payload,
        referer=MBC_REFERER,
    )

    try:
        data = json.loads(raw)
    except json.JSONDecodeError as exc:
        raise ScheduleError("MBC 스포츠플러스 JSON 응답을 해석하지 못했습니다.") from exc

    if data.get("result") != "S":
        raise ScheduleError(f"MBC 스포츠플러스 응답 result가 S가 아닙니다: {data.get('result')}")

    result_list = data.get("resultList")
    if not isinstance(result_list, list) or not result_list:
        raise ScheduleError(f"MBC 스포츠플러스 편성표가 비어 있습니다: {broadcast_date}")

    rows: list[ScheduleRow] = []
    for index, item in enumerate(result_list, start=1):
        if not isinstance(item, dict):
            continue

        start_time = mbc_time(item.get("frhms"))
        real_ymd = str(item.get("realYmd") or broadcast_date)
        real_day = parse_ymd(real_ymd)
        title = clean_text(str(item.get("pgmName") or ""))
        subtitle = clean_text(str(item.get("pgmTitle") or ""))
        if not title:
            continue

        broad_type = str(item.get("broadType") or "")
        full_title = title if not subtitle else f"{title} - {subtitle}"
        rows.append(
            ScheduleRow(
                collected_at=collected_at,
                source=MBC_SOURCE,
                channel=MBC_CHANNEL,
                broadcast_date=broadcast_date,
                real_date=ymd(real_day),
                start_time=start_time,
                start_datetime_kst=iso_kst(real_day, start_time),
                title=title,
                subtitle=subtitle,
                full_title=full_title,
                is_live=str(item.get("liveYn") or "") == "Y",
                is_first_run=broad_type == "Y",
                is_rerun=broad_type == "N",
                is_recorded=False,
                is_hd=str(item.get("hd") or "") == "Y",
                has_caption=str(item.get("caption") or "") == "Y",
                has_sign_language=str(item.get("suwhaYn") or "") == "Y",
                has_audio_description=str(item.get("dvsYn") or "") == "Y",
                age_rating=mbc_age_rating(item.get("ageGb")),
                source_id=f"mbcplus-sports-{item.get('seq') or f'{broadcast_date}-{index:03d}'}",
                source_url=MBC_REFERER,
            )
        )

    if not rows:
        raise ScheduleError(f"MBC 스포츠플러스 편성표를 찾지 못했습니다: {broadcast_date}")

    return rows


def date_range(start_date: date, days: int) -> Iterable[date]:
    for offset in range(days):
        yield start_date + timedelta(days=offset)


def resolve_path(path: Path) -> Path:
    return path if path.is_absolute() else Path.cwd() / path


def load_google_sheets_dependencies():
    try:
        import gspread
        from google.oauth2.service_account import Credentials
        from gspread.exceptions import WorksheetNotFound
    except ImportError as exc:
        raise ScheduleError(
            "Google Sheets 저장에 필요한 패키지가 없습니다. "
            "`python -m pip install -r requirements.txt`를 실행하세요."
        ) from exc
    return gspread, Credentials, WorksheetNotFound


def open_google_worksheet(
    service_account_path: Path,
    spreadsheet_id: str,
    worksheet_name: str,
):
    gspread, credentials_cls, worksheet_not_found = load_google_sheets_dependencies()
    service_account_path = resolve_path(service_account_path)

    if not service_account_path.exists():
        raise ScheduleError(f"서비스 계정 JSON 파일을 찾지 못했습니다: {service_account_path}")

    credentials = credentials_cls.from_service_account_file(
        str(service_account_path),
        scopes=GOOGLE_SHEETS_SCOPES,
    )
    client = gspread.authorize(credentials)
    spreadsheet = client.open_by_key(spreadsheet_id)

    try:
        return spreadsheet.worksheet(worksheet_name)
    except worksheet_not_found:
        return spreadsheet.add_worksheet(
            title=worksheet_name,
            rows=max(1000, 1),
            cols=len(SCHEDULE_FIELDS),
        )


def read_sheet_rows(worksheet) -> list[dict[str, str]]:
    values = worksheet.get_all_values()
    if not values:
        return []

    headers = [clean_text(header) for header in values[0]]
    if not any(headers):
        return []

    missing_fields = [field for field in SCHEDULE_FIELDS if field not in headers]
    if missing_fields:
        missing = ", ".join(missing_fields)
        raise ScheduleError(
            f"워크시트 첫 행에 필요한 컬럼이 없습니다: {missing}. "
            "전용 워크시트를 비우거나 올바른 헤더를 사용하세요."
        )

    rows: list[dict[str, str]] = []
    for values_row in values[1:]:
        padded = values_row + [""] * (len(headers) - len(values_row))
        raw_row = dict(zip(headers, padded))
        if any(raw_row.get(field, "") for field in SCHEDULE_FIELDS):
            rows.append({field: raw_row.get(field, "") for field in SCHEDULE_FIELDS})
    return rows


def write_sheet_rows(worksheet, rows: list[dict[str, str]]) -> None:
    rows.sort(
        key=lambda row: (
            row.get("broadcast_date", ""),
            row.get("source", ""),
            row.get("start_datetime_kst", ""),
            row.get("source_id", ""),
        )
    )
    values = [SCHEDULE_FIELDS] + [
        [row.get(field, "") for field in SCHEDULE_FIELDS] for row in rows
    ]

    worksheet.clear()
    worksheet.resize(rows=max(len(values), 1), cols=len(SCHEDULE_FIELDS))
    worksheet.update(values=values, range_name="A1", value_input_option="RAW")


def merge_sheet_rows(
    service_account_path: Path,
    spreadsheet_id: str,
    worksheet_name: str,
    fetched_rows: list[ScheduleRow],
) -> tuple[int, int]:
    replacement_keys = {
        (row.source, row.channel, row.broadcast_date) for row in fetched_rows
    }
    worksheet = open_google_worksheet(
        service_account_path,
        spreadsheet_id,
        worksheet_name,
    )
    existing_rows = read_sheet_rows(worksheet)
    kept_rows = [
        row
        for row in existing_rows
        if (row.get("source", ""), row.get("channel", ""), row.get("broadcast_date", ""))
        not in replacement_keys
    ]
    new_rows = [row.to_dict() for row in fetched_rows]
    write_sheet_rows(worksheet, kept_rows + new_rows)
    return len(new_rows), len(existing_rows) - len(kept_rows)


def read_existing_rows(path: Path) -> list[dict[str, str]]:
    if not path.exists():
        return []
    with path.open("r", encoding="utf-8-sig", newline="") as file:
        reader = csv.DictReader(file)
        if not reader.fieldnames:
            return []
        return [{field: row.get(field, "") for field in SCHEDULE_FIELDS} for row in reader]


def write_rows(path: Path, rows: list[dict[str, str]]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    rows.sort(
        key=lambda row: (
            row.get("broadcast_date", ""),
            row.get("source", ""),
            row.get("start_datetime_kst", ""),
            row.get("source_id", ""),
        )
    )
    with path.open("w", encoding="utf-8-sig", newline="") as file:
        writer = csv.DictWriter(file, fieldnames=SCHEDULE_FIELDS)
        writer.writeheader()
        writer.writerows(rows)


def merge_rows(output_path: Path, fetched_rows: list[ScheduleRow]) -> tuple[int, int]:
    replacement_keys = {
        (row.source, row.channel, row.broadcast_date) for row in fetched_rows
    }
    existing_rows = read_existing_rows(output_path)
    kept_rows = [
        row
        for row in existing_rows
        if (row.get("source", ""), row.get("channel", ""), row.get("broadcast_date", ""))
        not in replacement_keys
    ]
    new_rows = [row.to_dict() for row in fetched_rows]
    write_rows(output_path, kept_rows + new_rows)
    return len(new_rows), len(existing_rows) - len(kept_rows)


def collect(start_date: date, days: int, timeout: int) -> list[ScheduleRow]:
    collected_at = datetime.now(KST).isoformat(timespec="seconds")
    all_rows: list[ScheduleRow] = []
    errors: list[str] = []

    for target_date in date_range(start_date, days):
        for source_name, fetcher in (
            ("KBS N 스포츠", fetch_kbs_schedule),
            ("MBC 스포츠플러스", fetch_mbc_schedule),
        ):
            try:
                all_rows.extend(fetcher(target_date, collected_at, timeout))
            except ScheduleError as exc:
                errors.append(f"{source_name} {ymd(target_date)}: {exc}")

    if errors and not all_rows:
        raise ScheduleError("\n".join(errors))

    for message in errors:
        print(f"[WARN] {message}", file=sys.stderr)

    return all_rows


def build_arg_parser() -> argparse.ArgumentParser:
    today_kst = datetime.now(KST).date()
    default_spreadsheet_id = os.environ.get(
        "SPORTS_SCHEDULE_SPREADSHEET_ID",
        DEFAULT_SPREADSHEET_ID,
    )
    default_worksheet = os.environ.get(
        "SPORTS_SCHEDULE_WORKSHEET",
        DEFAULT_WORKSHEET,
    )
    default_service_account = Path(
        os.environ.get(
            "SPORTS_SCHEDULE_SERVICE_ACCOUNT",
            str(DEFAULT_SERVICE_ACCOUNT),
        )
    )
    parser = argparse.ArgumentParser(
        description="KBS N 스포츠와 MBC 스포츠플러스 편성표를 Google Sheets로 수집합니다."
    )
    parser.add_argument(
        "--date",
        type=parse_ymd,
        default=today_kst,
        help="수집 시작 날짜입니다. 형식: YYYYMMDD. 기본값: 오늘(KST).",
    )
    parser.add_argument(
        "--days",
        type=int,
        default=1,
        help="시작 날짜부터 수집할 일수입니다. 기본값: 1.",
    )
    parser.add_argument(
        "--spreadsheet-id",
        default=default_spreadsheet_id,
        help="저장할 Google Spreadsheet ID입니다.",
    )
    parser.add_argument(
        "--worksheet",
        default=default_worksheet,
        help=f"저장할 워크시트 이름입니다. 기본값: {DEFAULT_WORKSHEET}.",
    )
    parser.add_argument(
        "--service-account",
        type=Path,
        default=default_service_account,
        help="서비스 계정 JSON 키 파일 경로입니다. 기본값: service-account.json.",
    )
    parser.add_argument(
        "--csv-output",
        type=Path,
        default=None,
        help="선택 사항입니다. Google Sheets 저장 후 같은 데이터를 CSV에도 백업합니다.",
    )
    parser.add_argument(
        "--output",
        dest="csv_output",
        type=Path,
        help=argparse.SUPPRESS,
    )
    parser.add_argument(
        "--timeout",
        type=int,
        default=20,
        help="사이트 요청 제한 시간(초)입니다. 기본값: 20.",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Google Sheets에 저장하지 않고 수집 건수만 출력합니다.",
    )
    return parser


def main(argv: list[str] | None = None) -> int:
    parser = build_arg_parser()
    args = parser.parse_args(argv)

    if args.days < 1:
        parser.error("--days는 1 이상이어야 합니다.")
    if not args.spreadsheet_id:
        parser.error("--spreadsheet-id가 필요합니다.")
    if not args.worksheet:
        parser.error("--worksheet가 필요합니다.")

    try:
        rows = collect(args.date, args.days, args.timeout)
        if args.dry_run:
            print(f"수집 완료: {len(rows)}건 (dry-run)")
            return 0

        added, replaced = merge_sheet_rows(
            args.service_account,
            args.spreadsheet_id,
            args.worksheet,
            rows,
        )
        print(f"Google Sheets 저장 완료: {added}건 저장, 기존 {replaced}건 갱신")
        print(f"Spreadsheet ID: {args.spreadsheet_id}")
        print(f"Worksheet: {args.worksheet}")

        if args.csv_output:
            csv_added, csv_replaced = merge_rows(args.csv_output, rows)
            print(f"CSV 백업 완료: {csv_added}건 저장, 기존 {csv_replaced}건 갱신")
            print(f"CSV: {args.csv_output.resolve()}")
        return 0
    except ScheduleError as exc:
        print(f"[ERROR] {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
