<<<<<<< HEAD
# ULTRON

A personal, voice-first AI command center for a content creator. Built with Next.js App Router, TypeScript, Tailwind CSS, Gemini, ElevenLabs, Google OAuth (YouTube, Calendar, Gmail drafts), Supabase, Recall.ai, Vapi, Alpha Vantage, Web Push, and Telegram.

> **Runs in DEMO MODE out of the box** with zero API keys. Add any key to `.env.local` (or Vercel Environment Variables) and that integration switches to **LIVE** automatically.

## 1. Setup on Your Laptop

1. Install **Node.js LTS** (v20, v22, or v24) from [nodejs.org](https://nodejs.org).
2. Install packages:
   ```bash
   npm install
   ```
3. Copy `.env.example` to `.env.local`:
   ```bash
   cp .env.example .env.local
   ```
4. Start the app:
   ```bash
   npm run dev
   ```
5. Open [http://localhost:3000](http://localhost:3000) in **Google Chrome**.

## 2. Getting Your Keys

- **Core**:
  - Generate `AUTH_SECRET` with `npx auth secret` (32+ random characters).
  - Set `ALLOWED_EMAIL` to your personal Gmail address (no one else can sign in).
  - Set `NEXT_PUBLIC_APP_URL=http://localhost:3000` locally (and your Vercel URL in production).
- **Gemini (`GEMINI_API_KEY`, `GEMINI_MODEL`)**:
  - Open [Google AI Studio](https://aistudio.google.com/apikey) → **Create API key** in a project named `ultron`.
  - Check the recommended Flash model name in AI Studio (e.g. `gemini-2.5-flash`) and set `GEMINI_MODEL`.
- **ElevenLabs (`ELEVENLABS_API_KEY`, `ELEVENLABS_VOICE_ID`, `ELEVENLABS_MODEL_ID`)**:
  - Create an API key with **Text to Speech**, **Speech to Text**, and **Voices (read)** permissions.
  - Pick a Default or Voice Design voice and click **Copy Voice ID**.
- **Google OAuth (`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`)**:
  - In [Google Cloud Console](https://console.cloud.google.com) (same `ultron` project), enable:
    - **YouTube Data API v3**
    - **YouTube Analytics API**
    - **Google Calendar API**
    - **Gmail API** (for Module D drafts)
  - Configure the OAuth consent screen as **External**, keep it in **Testing**, and add your Gmail under **Test users**.
  - Create an OAuth 2.0 **Web application** client with:
    - Authorized JavaScript origins: `http://localhost:3000` and `https://<your-app>.vercel.app`
    - Authorized redirect URIs: `http://localhost:3000/api/auth/callback/google` and `https://<your-app>.vercel.app/api/auth/callback/google`
- **Supabase (`SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`)**:
  - Run the SQL files in `supabase/` in Supabase **SQL Editor**:
    1. `supabase/schema.sql`
    2. `supabase/notes.sql`
    3. `supabase/tasks_v2.sql`
    4. `supabase/documents.sql`
    5. `supabase/semantic.sql`
    6. `supabase/automations.sql`
    7. `supabase/backups.sql`

## 3. Web Push & Cron Schedulers (Module B, C, G)

1. Generate VAPID keys once:
   ```bash
   npx web-push generate-vapid-keys
   ```
   Put `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, and `VAPID_SUBJECT=mailto:you@gmail.com` in `.env.local` and Vercel.
2. Set `CRON_SECRET` to a random string.
3. `vercel.json` runs the daily briefing, evening recap, weekly review, and daily reminder safety check on Vercel Hobby.
4. For **5-minute task reminders** and **15-minute automations** on Vercel Hobby, create free jobs on [cron-job.org](https://cron-job.org):
   - URL 1: `https://<your-app>.vercel.app/api/cron/reminders` (every 5 minutes)
   - URL 2: `https://<your-app>.vercel.app/api/cron/automations` (every 15 minutes)
   - Header on both: `Authorization: Bearer <your CRON_SECRET>`

## 4. Deploy to Vercel

1. Run `npm run build` locally to confirm zero TypeScript or build errors.
2. Push to a **private** GitHub repository (confirm `.env.local` is NOT committed).
3. Import the repo in [vercel.com](https://vercel.com), add your environment variables, and deploy.
4. Update `NEXT_PUBLIC_APP_URL` in Vercel to `https://<your-app>.vercel.app` and redeploy.
5. Open the Vercel URL on your phone and install it to your Home Screen (Safari → Share → Add to Home Screen on iOS; Chrome → Install app on Android).

## 5. Troubleshooting

- **`redirect_uri_mismatch`**: Check Google Cloud Credentials → Authorized redirect URIs match `http://localhost:3000/api/auth/callback/google` and `https://<your-app>.vercel.app/api/auth/callback/google` with no trailing slash.
- **`403 accessNotConfigured`**: Enable YouTube Data API v3, YouTube Analytics API, Google Calendar API, and Gmail API in the same Google Cloud project as your OAuth client.
- **`429`**: Rate limit or daily quota reached. Wait a moment or check AI Studio / Google Cloud Quotas.
- **"voice not available for free users"**: Community Voice Library voices require a paid ElevenLabs plan via API. Switch to a Default or Voice Design voice.
- **Mic not working**: Browsers require **HTTPS** or `http://localhost`. Use Chrome and allow microphone access in the address bar lock icon.
=======
# Ultron-Code
>>>>>>> 33cdcb6d4ee04d0553007d0f436cce7e92103bd3
