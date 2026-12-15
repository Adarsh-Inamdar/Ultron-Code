import type { CalendarEvent } from "@/lib/types";
import { ymdIST } from "@/lib/time";

const at = (dayOffset: number, hh: number, mm = 0) => {
  const ymd = ymdIST(new Date(Date.now() + dayOffset * 86400000));
  return new Date(`${ymd}T${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}:00+05:30`).toISOString();
};

export function mockEvents(): CalendarEvent[] {
  return [
    {
      id: "e1",
      title: "Brand call — NovaTech (sponsorship)",
      start: at(0, 15, 30),
      end: at(0, 16, 0),
      meetUrl: "https://meet.google.com/abc-defg-hij",
      attendees: ["partnerships@novatech.example", "you"],
      description: "Discuss 60s integration in the Wow! Signal video.",
    },
    {
      id: "e2",
      title: "Editor sync — Voyager Part 2",
      start: at(0, 18, 0),
      end: at(0, 18, 30),
      meetUrl: "https://meet.google.com/xyz-uvwq-rst",
      attendees: ["editor@studio.example", "you"],
    },
    {
      id: "e3",
      title: "Podcast guest — Cosmic Chai",
      start: at(1, 12, 0),
      end: at(1, 13, 0),
      meetUrl: "https://meet.google.com/pod-cast-chai",
      attendees: ["host@cosmicchai.example", "you"],
    },
    {
      id: "e4",
      title: "Script writing block",
      start: at(2, 10, 0),
      end: at(2, 12, 0),
      attendees: ["you"],
    },
  ];
}

export function mockMeetingNotes(title: string) {
  return {
    summary: `${title}: NovaTech wants a 60-second integration in the Wow! Signal video, publishing Saturday. Budget agreed in principle; they will send the brief by tomorrow.`,
    decisions: ["60s mid-roll integration, not pre-roll", "Creator keeps final script approval", "Publish date stays Saturday 7 PM IST"],
    actionItems: ["Send media kit + rate card to NovaTech", "Draft integration script by Thursday", "Share analytics screenshot (last 90 days)"],
  };
}
