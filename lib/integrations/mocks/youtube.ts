import type { CommentItem, DailyStat, VideoItem, YouTubeOverview } from "@/lib/types";
import { ymdIST } from "@/lib/time";

/** Next 7:00 PM IST (the channel's upload slot). */
function nextUploadSlot(now: number) {
  const today = new Date(`${ymdIST(new Date(now))}T19:00:00+05:30`).getTime();
  return today > now ? today : today + DAY;
}
import { mulberry32 } from "./random";

const DAY = 86400000;


export function mockYouTubeOverview(): YouTubeOverview {
  const rnd = mulberry32(46000);
  const now = Date.now();

  const daily: DailyStat[] = [];
  for (let i = 179; i >= 0; i--) {
    const trend = 1 + (179 - i) / 260; // gentle growth
    const weekday = new Date(now - i * DAY).getDay();
    const weekend = weekday === 0 || weekday === 6 ? 1.18 : 1;
    const spike = rnd() > 0.93 ? 1.9 + rnd() : 1;
    const views = Math.round((6200 + rnd() * 3200) * trend * weekend * spike);
    const avgViewDurationSec = Math.round(255 + rnd() * 70);
    daily.push({
      date: ymdIST(new Date(now - i * DAY)),
      views,
      watchHours: Math.round((views * avgViewDurationSec) / 3600),
      subscribersGained: Math.round(views * (0.011 + rnd() * 0.006)),
      avgViewDurationSec,
    });
  }

  const titles: [string, VideoItem["status"]][] = [
    ["The Wow! Signal: 72 Seconds Nobody Can Explain", "scheduled"],
    ["Voyager's Golden Record — What Aliens Will Hear", "public"],
    ["The Baghdad Battery: Ancient Electricity?", "public"],
    ["Why Is Tabby's Star Flickering?", "public"],
    ["The Antikythera Mechanism, Explained in 9 Minutes", "public"],
    ["Oumuamua: Rock, Probe, or Something Else?", "public"],
    ["The Hum: A Sound Only Some People Hear", "public"],
    ["Fermi Paradox — Where Is Everybody?", "public"],
  ];
  const videos: VideoItem[] = titles.map(([title, status], i) => {
    const age = i === 0 ? -0.3 : i * 3.5 + rnd() * 2;
    const views = status === "scheduled" ? 0 : Math.round((180000 - i * 14000) * (0.6 + rnd() * 0.8));
    return {
      id: `v${i + 1}`,
      title,
      publishedAt: new Date(status === "scheduled" ? nextUploadSlot(now) : now - age * DAY).toISOString(),
      views,
      likes: Math.round(views * (0.035 + rnd() * 0.02)),
      comments: Math.round(views * (0.002 + rnd() * 0.002)),
      durationSec: Math.round(420 + rnd() * 720),
      thumbHue: Math.round(rnd() * 360),
      status,
    };
  });

  const comments: CommentItem[] = [
    {
      id: "c1",
      videoId: "v2",
      videoTitle: videos[1].title,
      author: "@cosmic_kiran",
      text: "Bhai part 2 kab aayega?? Golden record wala segment goosebumps tha 🔥",
      publishedAt: new Date(now - 2 * 3600000).toISOString(),
      likes: 214,
      draftReply: "Bilkul! Part 2 Saturday ko aa raha hai 🚀 Notification on rakhna.",
    },
    {
      id: "c2",
      videoId: "v3",
      videoTitle: videos[2].title,
      author: "@ArchaeoNerd",
      text: "Great video but most archaeologists think it was used for storing scrolls, not electricity.",
      publishedAt: new Date(now - 5 * 3600000).toISOString(),
      likes: 88,
      draftReply: "Fair point — the scroll-storage theory is the mainstream view, and I should have given it more time. Pinning this for others. 🙏",
    },
    {
      id: "c3",
      videoId: "v4",
      videoTitle: videos[3].title,
      author: "@priya.explores",
      text: "Your narration is so calming. Can you do one on the Bermuda Triangle?",
      publishedAt: new Date(now - 9 * 3600000).toISOString(),
      likes: 52,
      draftReply: "Thank you Priya! Bermuda Triangle is on the list — but with the real data, not the myths 😉",
    },
    {
      id: "c4",
      videoId: "v2",
      videoTitle: videos[1].title,
      author: "@rahul_dev",
      text: "Sources please? Want to read more about the record's contents.",
      publishedAt: new Date(now - 26 * 3600000).toISOString(),
      likes: 19,
      draftReply: "Sources are in the description 👇 NASA JPL's Golden Record page is the best starting point.",
    },
  ];

  const subscribers = 46280;
  return {
    channel: {
      id: "UC_demo_beyondtheunknown",
      title: "Beyond The Unknown",
      handle: "@beyondtheunknown",
      avatarInitials: "BTU",
      subscribers,
      videoCount: 142,
      totalViews: 6_840_000,
    },
    daily,
    monetization: { subscribers, subscribersGoal: 1000, publicWatchHours12mo: 3640, watchHoursGoal: 4000 },
    videos,
    comments,
  };
}

export function mockVideoIdeas(topic?: string) {
  const t = topic?.trim();
  return [
    { title: t ? `${t}: The Part Nobody Talks About` : "The Signal From Proxima — Real or Noise?", angle: "Mystery hook + data reveal at 60%", why: "Similar to your top video (Wow! Signal) — 2.3× avg CTR on 'signal' titles." },
    { title: "5 Objects NASA Can't Explain (2026 Edition)", angle: "Listicle, fast cuts, one deep-dive", why: "List formats hold 18% better AVD on your channel." },
    { title: t ? `I Investigated ${t} for 30 Days` : "The Lost Cosmonauts — Myth or Cover-up?", angle: "Personal-journey framing", why: "Comments ask for 'investigation' style 40+ times this month." },
    { title: "What If Voyager Hit Something?", angle: "Speculative 'what if' with real physics", why: "Voyager content is your #2 traffic source from search." },
    { title: "The Oldest Map of the Stars Is Hiding in a Cave", angle: "Ancient tech crossover", why: "Ancient-tech videos bring 31% new viewers." },
  ];
}

export function mockScript(idea: string, length: string) {
  const topic = idea.trim() || "The Wow! Signal";
  return {
    hook: `1977. Ek radio telescope ne 72 seconds tak kuch suna… aur uske baad kabhi nahi. Aaj hum dhoondhenge — ${topic} ke peeche sach kya hai?`,
    script: [
      `[0:00] HOOK — Cold open on the printout. Zoom into “6EQUJ5”.`,
      `[0:20] CONTEXT — Who, where, why the Big Ear telescope was listening.`,
      `[1:30] THE MYSTERY — Why this signal looked artificial. Explain hydrogen line simply.`,
      `[3:30] THEORIES — Comets, satellites, Earth interference — and why each falls short.`,
      `[5:30] TWIST — The 2020s re-analysis and what it changed.`,
      `[${length === "short" ? "0:50" : "7:30"}] OUTRO — “Kabhi kabhi universe sirf ek baar bolta hai.” CTA: Part 2.`,
    ],
    titles: [`${topic}: 72 Seconds Nobody Can Explain`, `Did We Already Hear Aliens? (${topic})`, `The Signal That Never Came Back`],
    description: `In 1977, a radio telescope picked up a signal so strong an astronomer wrote “Wow!” next to it. In this video we break down ${topic} — the data, the theories, and what scientists think today.\n\n⏱ Chapters\n0:00 The printout\n1:30 Why it looked artificial\n3:30 Theories\n5:30 The twist\n\n#space #mystery #science`,
    tags: ["wow signal", "seti", "aliens", "space mystery", "radio signal", "big ear telescope", "unexplained"],
    thumbnailText: ["72 SECONDS", "NEVER AGAIN", "WOW!"],
  };
}
