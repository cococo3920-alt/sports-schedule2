import "server-only";

import { readFile } from "node:fs/promises";
import path from "node:path";
import type { JWTInput } from "google-auth-library";
import { google } from "googleapis";
import {
  normalizeSheetValues,
  type ScheduleItem,
  type SheetCell,
} from "@/lib/schedule";

const DEFAULT_SPREADSHEET_ID = "1L571Q-z14Qm1VBOqCzGQIJfb7CApkmsbEdBmhodH6u0";
const DEFAULT_WORKSHEET = "sports_schedule";
const LOCAL_SERVICE_ACCOUNT_FILE = "service-account.json";
const SCOPES = ["https://www.googleapis.com/auth/spreadsheets.readonly"];

export async function readScheduleRows(): Promise<ScheduleItem[]> {
  const spreadsheetId =
    process.env.GOOGLE_SHEETS_SPREADSHEET_ID || DEFAULT_SPREADSHEET_ID;
  const worksheet = process.env.GOOGLE_SHEETS_WORKSHEET || DEFAULT_WORKSHEET;
  const credentials = await loadServiceAccountCredentials();

  const auth = new google.auth.GoogleAuth({
    credentials,
    scopes: SCOPES,
  });
  const sheets = google.sheets({ version: "v4", auth });
  const range = `${quoteWorksheetName(worksheet)}!A:U`;
  const response = await sheets.spreadsheets.values.get({
    spreadsheetId,
    range,
    valueRenderOption: "UNFORMATTED_VALUE",
    dateTimeRenderOption: "FORMATTED_STRING",
  });

  return normalizeSheetValues((response.data.values || []) as SheetCell[][]);
}

async function loadServiceAccountCredentials(): Promise<JWTInput> {
  const encoded = process.env.GOOGLE_SERVICE_ACCOUNT_JSON_BASE64;
  if (encoded) {
    return parseServiceAccount(
      Buffer.from(encoded, "base64").toString("utf8"),
      "GOOGLE_SERVICE_ACCOUNT_JSON_BASE64",
    );
  }

  if (process.env.NODE_ENV !== "production") {
    try {
      const localJson = await readFile(
        path.join(process.cwd(), LOCAL_SERVICE_ACCOUNT_FILE),
        "utf8",
      );
      return parseServiceAccount(localJson, LOCAL_SERVICE_ACCOUNT_FILE);
    } catch {
      // Local fallback is optional. Production must use the base64 env var.
    }
  }

  throw new Error(
    "Google Sheets 인증 정보가 없습니다. GOOGLE_SERVICE_ACCOUNT_JSON_BASE64를 설정하세요.",
  );
}

function parseServiceAccount(json: string, source: string): JWTInput {
  const parsed = JSON.parse(json) as JWTInput;
  if (!parsed.client_email || !parsed.private_key) {
    throw new Error(`${source}에 client_email 또는 private_key가 없습니다.`);
  }

  return parsed;
}

function quoteWorksheetName(name: string): string {
  return `'${name.replaceAll("'", "''")}'`;
}
