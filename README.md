# Sports Schedule Collector

KBS N 스포츠와 MBC 스포츠플러스 편성표를 수집해 Google Sheets에 저장합니다.

## Next.js 대시보드

이 저장소에는 Google Sheets의 `sports_schedule` 워크시트를 읽는 Next.js 대시보드도 포함되어 있습니다. 기존 Python 수집기는 시트를 갱신하고, Next.js 앱은 시트를 읽기 전용 데이터 소스로 사용합니다.

### 로컬 실행

```powershell
npm.cmd install
npm.cmd run dev
```

브라우저에서 `http://localhost:3000`을 엽니다. 개발 환경에서는 루트의 `service-account.json`을 자동으로 읽을 수 있습니다.

환경변수로 실행하려면 `.env.local`을 만들고 아래 값을 설정합니다.

```text
GOOGLE_SERVICE_ACCOUNT_JSON_BASE64=
GOOGLE_SHEETS_SPREADSHEET_ID=1L571Q-z14Qm1VBOqCzGQIJfb7CApkmsbEdBmhodH6u0
GOOGLE_SHEETS_WORKSHEET=sports_schedule
```

`GOOGLE_SERVICE_ACCOUNT_JSON_BASE64` 값은 아래 명령으로 만들 수 있습니다.

```powershell
[Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes((Get-Content .\service-account.json -Raw)))
```

### API

```text
GET /api/schedule?date=20260515&channel=all&q=야구
```

- `date`: `YYYYMMDD`
- `channel`: `all`, `kbsn`, `mbcplus`
- `q`: 선택 검색어

응답에는 필터링된 편성 목록, 채널별 현재 방송, 다음 방송, 요약 카운트가 포함됩니다. Google Sheets 읽기 결과는 10분 단위로 재검증됩니다.

### Vercel 배포

Vercel Project Environment Variables에 아래 값을 등록합니다.

```text
GOOGLE_SERVICE_ACCOUNT_JSON_BASE64
GOOGLE_SHEETS_SPREADSHEET_ID
GOOGLE_SHEETS_WORKSHEET
```

`service-account.json` 파일은 커밋하거나 Vercel에 업로드하지 않습니다. 서비스 계정 이메일은 대상 Google Spreadsheet에 읽기 권한 이상으로 공유되어 있어야 합니다.

## 준비

1. Google Cloud 서비스 계정 JSON 키 파일을 프로젝트 폴더에 둡니다.

```text
service-account.json
```

2. 서비스 계정 이메일을 대상 Google Spreadsheet에 편집자 권한으로 공유합니다.

3. Python 패키지를 설치합니다.

```powershell
python -m pip install -r requirements.txt
```

기본 Spreadsheet ID:

```text
1L571Q-z14Qm1VBOqCzGQIJfb7CApkmsbEdBmhodH6u0
```

기본 워크시트 이름:

```text
sports_schedule
```

## 실행

PowerShell에서 현재 폴더로 이동한 뒤 실행합니다.

```powershell
.\run_collect.ps1
```

실행 정책 오류가 나면 아래처럼 실행합니다.

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\run_collect.ps1
```

특정 날짜를 수집하려면:

```powershell
.\run_collect.ps1 -Date 20260513
```

여러 날짜를 수집하려면:

```powershell
.\run_collect.ps1 -Date 20260513 -Days 3
```

다른 워크시트에 저장하려면:

```powershell
.\run_collect.ps1 -Worksheet "sports_schedule_test"
```

CSV 백업도 같이 남기려면:

```powershell
.\run_collect.ps1 -CsvOutput ".\data\sports_schedule.csv"
```

## 매일 자동 실행 등록

아래 명령은 Windows 작업 스케줄러에 매일 오전 7시 실행 작업을 등록합니다.

```powershell
.\setup_daily_task.ps1 -Time "07:00"
```

실행 정책 오류가 나면:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\setup_daily_task.ps1 -Time "07:00"
```

Python이 PATH에 없다면 `-PythonExe`로 전체 경로를 지정합니다.

```powershell
.\setup_daily_task.ps1 -Time "07:00" -PythonExe "C:\Path\To\python.exe"
```

## 갱신 방식

같은 `source + channel + broadcast_date` 조합의 기존 행은 새 수집 결과로 교체합니다. 방송사 편성표가 당일 수정될 수 있으므로 단순 누적 저장보다 이 방식이 안전합니다.

워크시트 첫 행은 스크립트가 관리하는 헤더입니다. 기존 데이터가 있는 시트보다는 전용 워크시트를 쓰는 것을 권장합니다.
