import type { CallRecord, LiveCall } from "@/lib/types";

const ago = (min: number) => new Date(Date.now() - min * 60000).toISOString();

export function mockCallLog(): CallRecord[] {
  return [
    { id: "k1", caller: "Ananya — NovaTech", number: "+91 98•• ••4421", startedAt: ago(48), durationSec: 214, summary: "Wants to confirm Saturday publish date for the sponsored segment. Asked for a call back before 6 PM.", intent: "Brand deal", missed: false },
    { id: "k2", caller: "Unknown", number: "+91 70•• ••9013", startedAt: ago(130), durationSec: 22, summary: "Pre-recorded loan offer. Ultron ended the call politely.", intent: "Spam", missed: false },
    { id: "k3", caller: "Mom", number: "+91 99•• ••0007", startedAt: ago(205), durationSec: 0, summary: "Missed call. No voicemail.", intent: "Personal", missed: true },
    { id: "k4", caller: "Rohit — SkyLabs", number: "+91 81•• ••5520", startedAt: ago(1440 + 75), durationSec: 341, summary: "Collab idea: joint video on satellite debris. Wants a 20-min call next week.", intent: "Brand deal", missed: false },
    { id: "k5", caller: "Unknown", number: "+1 415 ••• ••88", startedAt: ago(1440 + 300), durationSec: 0, summary: "Missed call from US number. No voicemail.", intent: "Other", missed: true },
  ];
}

export function mockLiveCall(): LiveCall {
  return {
    id: "live1",
    caller: "Meera — Cosmic Chai Podcast",
    number: "+91 90•• ••3314",
    startedAt: ago(1.5),
    transcriptTail: "“…haan, main Ultron hoon, an AI assistant. Aap apna naam aur kaam bata dijiye, main unhe message de dunga.”",
  };
}
