import "server-only";
import { google } from "googleapis";
import { getGoogleOAuthClient } from "@/lib/google-auth";
import type { CalendarEvent, IntegrationMode } from "@/lib/types";
import { mockEvents } from "./mocks/calendar";

export interface CalendarAdapter {
  mode: IntegrationMode;
  listEvents(range: { from: Date; to: Date }): Promise<CalendarEvent[]>;
  createEvent(params: {
    title: string;
    start: string;
    durationMin: number;
    guests?: string[];
    addMeet?: boolean;
    description?: string;
    privateReminderMinutes?: number;
  }): Promise<{ ok: boolean; demo?: boolean; event?: CalendarEvent; htmlLink?: string }>;
}

// 2-minute cache for calendar reads
let cachedEvents: { key: string; data: CalendarEvent[]; expiresAt: number } | null = null;
const CACHE_TTL_MS = 2 * 60 * 1000;

const mock: CalendarAdapter = {
  mode: "demo",
  async listEvents({ from, to }) {
    return mockEvents().filter((e) => new Date(e.end) >= from && new Date(e.start) <= to);
  },
  async createEvent({ title, start, durationMin, guests = [], addMeet, description }) {
    const end = new Date(new Date(start).getTime() + durationMin * 60000).toISOString();
    return {
      ok: true,
      demo: true,
      event: {
        id: `demo-evt-${Date.now()}`,
        title,
        start,
        end,
        meetUrl: addMeet ? "https://meet.google.com/demo-ultron-call" : undefined,
        attendees: ["you", ...guests],
        description,
      },
    };
  },
};

export async function getCalendar(sessionFallback?: {
  email?: string | null;
  encryptedRefreshToken?: string;
  scopes?: string[];
}): Promise<CalendarAdapter> {
  const oauth = await getGoogleOAuthClient(sessionFallback);
  if (!oauth) return mock;

  return {
    mode: "live",
    async listEvents({ from, to }) {
      const key = `${from.toISOString().slice(0, 13)}:${to.toISOString().slice(0, 13)}`;
      if (cachedEvents && cachedEvents.key === key && cachedEvents.expiresAt > Date.now()) {
        return cachedEvents.data;
      }

      const cal = google.calendar({ version: "v3", auth: oauth.auth });
      const res = await cal.events.list({
        calendarId: "primary",
        timeMin: from.toISOString(),
        timeMax: to.toISOString(),
        singleEvents: true,
        orderBy: "startTime",
        maxResults: 50,
      });

      const list: CalendarEvent[] = (res.data.items ?? []).map((e) => ({
        id: e.id ?? crypto.randomUUID(),
        title: e.summary ?? "Untitled event",
        start: e.start?.dateTime ?? e.start?.date ?? new Date().toISOString(),
        end: e.end?.dateTime ?? e.end?.date ?? new Date().toISOString(),
        meetUrl: e.hangoutLink ?? e.conferenceData?.entryPoints?.find((p) => p.entryPointType === "video")?.uri ?? undefined,
        attendees: (e.attendees ?? []).map((a) => a.email ?? "guest"),
        description: e.description ?? undefined,
      }));

      cachedEvents = { key, data: list, expiresAt: Date.now() + CACHE_TTL_MS };
      return list;
    },

    async createEvent({ title, start, durationMin, guests = [], addMeet = true, description, privateReminderMinutes }) {
      const cal = google.calendar({ version: "v3", auth: oauth.auth });
      const startDate = new Date(start);
      const endDate = new Date(startDate.getTime() + durationMin * 60000);

      const res = await cal.events.insert({
        calendarId: "primary",
        conferenceDataVersion: addMeet ? 1 : 0,
        sendUpdates: guests.length > 0 ? "all" : "none",
        requestBody: {
          summary: title,
          description,
          start: { dateTime: startDate.toISOString(), timeZone: "Asia/Kolkata" },
          end: { dateTime: endDate.toISOString(), timeZone: "Asia/Kolkata" },
          visibility: privateReminderMinutes ? "private" : undefined,
          attendees: guests.map((email) => ({ email })),
          reminders: privateReminderMinutes
            ? { useDefault: false, overrides: [{ method: "popup", minutes: privateReminderMinutes }] }
            : undefined,
          conferenceData: addMeet
            ? {
                createRequest: {
                  requestId: crypto.randomUUID(),
                  conferenceSolutionKey: { type: "hangoutsMeet" },
                },
              }
            : undefined,
        },
      });

      cachedEvents = null;
      const e = res.data;
      return {
        ok: true,
        htmlLink: e.htmlLink ?? undefined,
        event: {
          id: e.id ?? crypto.randomUUID(),
          title: e.summary ?? title,
          start: e.start?.dateTime ?? startDate.toISOString(),
          end: e.end?.dateTime ?? endDate.toISOString(),
          meetUrl: e.hangoutLink ?? undefined,
          attendees: (e.attendees ?? []).map((a) => a.email ?? "guest"),
          description: e.description ?? undefined,
        },
      };
    },
  };
}
