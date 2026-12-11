import "server-only";
import { Readable } from "node:stream";
import { google } from "googleapis";
import { getGoogleOAuthClient, UPLOAD_SCOPE } from "@/lib/google-auth";
import type { CommentItem, DailyStat, IntegrationMode, VideoItem, YouTubeOverview } from "@/lib/types";
import { ymdIST } from "@/lib/time";
import { mockYouTubeOverview } from "./mocks/youtube";

export interface YouTubeAdapter {
  mode: IntegrationMode;
  getOverview(): Promise<YouTubeOverview>;
  postCommentReply(commentId: string, text: string): Promise<{ ok: boolean; demo?: boolean; id?: string; error?: string }>;
  scheduleUpload(params: {
    title: string;
    description?: string;
    tags?: string[];
    publishAt?: string;
    privacy?: "public" | "unlisted" | "private";
    fileBuffer?: Buffer;
    mimeType?: string;
  }): Promise<{ ok: boolean; demo?: boolean; videoId?: string; message: string }>;
}

// 10-minute in-memory cache for YouTube analytics & overview (saves daily quota)
let cachedOverview: { data: YouTubeOverview; expiresAt: number } | null = null;
const CACHE_TTL_MS = 10 * 60 * 1000;

function parseIsoDuration(iso: string | null | undefined): number {
  if (!iso) return 0;
  const m = iso.match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
  if (!m) return 0;
  return Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0);
}

const mockAdapter: YouTubeAdapter = {
  mode: "demo",
  async getOverview() {
    return mockYouTubeOverview();
  },
  async postCommentReply(commentId) {
    return { ok: true, demo: true, id: `demo-reply-${commentId}`, error: undefined };
  },
  async scheduleUpload({ title, publishAt }) {
    return {
      ok: true,
      demo: true,
      videoId: `demo-vid-${Date.now()}`,
      message: `Scheduled "${title}"${publishAt ? ` for ${publishAt}` : ""} (DEMO mode).`,
    };
  },
};

export async function getYouTube(sessionFallback?: {
  email?: string | null;
  encryptedRefreshToken?: string;
  scopes?: string[];
}): Promise<YouTubeAdapter> {
  const oauth = await getGoogleOAuthClient(sessionFallback);
  if (!oauth) return mockAdapter;

  return {
    mode: "live",
    async getOverview() {
      if (cachedOverview && cachedOverview.expiresAt > Date.now()) {
        return cachedOverview.data;
      }

      const yt = google.youtube({ version: "v3", auth: oauth.auth });
      const ytAnalytics = google.youtubeAnalytics({ version: "v2", auth: oauth.auth });

      const chRes = await yt.channels.list({
        part: ["snippet", "statistics", "contentDetails"],
        mine: true,
      });
      const ch = chRes.data.items?.[0];
      if (!ch) {
        return mockYouTubeOverview();
      }

      const channelTitle = ch.snippet?.title ?? "My Channel";
      const initials = channelTitle
        .split(/\s+/)
        .map((w) => w[0])
        .join("")
        .slice(0, 3)
        .toUpperCase();

      const subscribers = Number(ch.statistics?.subscriberCount ?? 0);
      const videoCount = Number(ch.statistics?.videoCount ?? 0);
      const totalViews = Number(ch.statistics?.viewCount ?? 0);

      // Fetch analytics for last 180 days (YouTube Analytics API v2)
      const endDate = ymdIST(new Date());
      const startDate = ymdIST(new Date(Date.now() - 180 * 86400000));
      let daily: DailyStat[] = [];
      let watchHours12mo = 0;

      try {
        const aRes = await ytAnalytics.reports.query({
          ids: "channel==MINE",
          startDate,
          endDate,
          metrics: "views,estimatedMinutesWatched,subscribersGained,averageViewDuration",
          dimensions: "day",
          sort: "day",
        });
        daily = (aRes.data.rows ?? []).map((row) => ({
          date: String(row[0]),
          views: Number(row[1] ?? 0),
          watchHours: Math.round(Number(row[2] ?? 0) / 60),
          subscribersGained: Number(row[3] ?? 0),
          avgViewDurationSec: Number(row[4] ?? 0),
        }));
      } catch {
        // If Analytics API isn't enabled yet or channel is brand-new, fall back to empty daily series
        daily = [];
      }

      try {
        const yearStart = ymdIST(new Date(Date.now() - 365 * 86400000));
        const yRes = await ytAnalytics.reports.query({
          ids: "channel==MINE",
          startDate: yearStart,
          endDate,
          metrics: "estimatedMinutesWatched",
        });
        const mins = Number(yRes.data.rows?.[0]?.[0] ?? 0);
        watchHours12mo = Math.round(mins / 60);
      } catch {
        watchHours12mo = daily.reduce((s, d) => s + d.watchHours, 0);
      }

      // Latest uploads
      const uploadsPlaylistId = ch.contentDetails?.relatedPlaylists?.uploads;
      let videos: VideoItem[] = [];
      if (uploadsPlaylistId) {
        const pl = await yt.playlistItems.list({
          part: ["contentDetails"],
          playlistId: uploadsPlaylistId,
          maxResults: 10,
        });
        const ids = (pl.data.items ?? []).map((i) => i.contentDetails?.videoId).filter((v): v is string => Boolean(v));
        if (ids.length) {
          const vRes = await yt.videos.list({
            part: ["snippet", "statistics", "contentDetails", "status"],
            id: ids,
          });
          videos = (vRes.data.items ?? []).map((v, idx) => {
            const st = v.status?.privacyStatus;
            const publishAt = v.status?.publishAt;
            return {
              id: v.id ?? `v-${idx}`,
              title: v.snippet?.title ?? "Untitled",
              publishedAt: publishAt || v.snippet?.publishedAt || new Date().toISOString(),
              views: Number(v.statistics?.viewCount ?? 0),
              likes: Number(v.statistics?.likeCount ?? 0),
              comments: Number(v.statistics?.commentCount ?? 0),
              durationSec: parseIsoDuration(v.contentDetails?.duration),
              thumbHue: (idx * 47 + 20) % 360,
              status: publishAt ? "scheduled" : st === "private" ? "private" : "public",
            };
          });
        }
      }

      // Recent comment threads
      let comments: CommentItem[] = [];
      try {
        const cRes = await yt.commentThreads.list({
          part: ["snippet"],
          allThreadsRelatedToChannelId: ch.id!,
          maxResults: 10,
          order: "time",
        });
        const videoTitleMap = new Map(videos.map((v) => [v.id, v.title]));
        comments = (cRes.data.items ?? []).map((t) => {
          const top = t.snippet?.topLevelComment?.snippet;
          const vid = top?.videoId ?? "";
          return {
            id: t.snippet?.topLevelComment?.id ?? t.id ?? crypto.randomUUID(),
            videoId: vid,
            videoTitle: videoTitleMap.get(vid) ?? "Recent video",
            author: top?.authorDisplayName ?? "Viewer",
            text: top?.textOriginal ?? top?.textDisplay ?? "",
            publishedAt: top?.publishedAt ?? new Date().toISOString(),
            likes: Number(top?.likeCount ?? 0),
            draftReply: "Thanks for watching! Appreciate your thoughts 🙌",
          };
        });
      } catch {
        comments = [];
      }

      const overview: YouTubeOverview = {
        channel: {
          id: ch.id ?? "mine",
          title: channelTitle,
          handle: ch.snippet?.customUrl ?? `@${channelTitle.toLowerCase().replace(/\s+/g, "")}`,
          avatarInitials: initials || "YT",
          subscribers,
          videoCount,
          totalViews,
        },
        daily,
        monetization: {
          subscribers,
          subscribersGoal: 1000,
          publicWatchHours12mo: watchHours12mo,
          watchHoursGoal: 4000,
        },
        videos,
        comments,
      };

      cachedOverview = { data: overview, expiresAt: Date.now() + CACHE_TTL_MS };
      return overview;
    },

    async postCommentReply(commentId, text) {
      const yt = google.youtube({ version: "v3", auth: oauth.auth });
      const res = await yt.comments.insert({
        part: ["snippet"],
        requestBody: {
          snippet: {
            parentId: commentId,
            textOriginal: text,
          },
        },
      });
      cachedOverview = null;
      return { ok: true, id: res.data.id ?? undefined };
    },

    async scheduleUpload({ title, description, tags, publishAt, privacy = "private", fileBuffer, mimeType }) {
      if (!oauth.scopes.includes(UPLOAD_SCOPE)) {
        return {
          ok: false,
          message: "YouTube upload permission not granted. Turn on 'Allow uploads' in Settings and reconnect Google.",
        };
      }
      if (!fileBuffer) {
        return {
          ok: false,
          message: "No video file was attached. Upload an MP4/MOV file in YouTube → Schedule.",
        };
      }
      const yt = google.youtube({ version: "v3", auth: oauth.auth });
      const res = await yt.videos.insert({
        part: ["snippet", "status"],
        requestBody: {
          snippet: {
            title,
            description: description ?? "",
            tags: tags ?? [],
          },
          status: {
            privacyStatus: publishAt ? "private" : privacy,
            publishAt: publishAt || undefined,
          },
        },
        media: {
          mimeType: mimeType || "video/mp4",
          body: Readable.from(fileBuffer),
        },
      });
      cachedOverview = null;
      return {
        ok: true,
        videoId: res.data.id ?? undefined,
        message: `Uploaded "${title}" (ID: ${res.data.id})`,
      };
    },
  };
}
