# Hunter

A local job-hunting agent. Hunter searches job boards and company career pages with your filters, then tailors your LaTeX CV for the jobs you pick. Tailoring uses your **Claude subscription** through the Claude Code CLI, not the API.

## Run

```bash
npm install
npm start
```

The app opens at http://localhost:4747. Stop it with `Ctrl + C`.

## Pages

- **Find jobs:** search by keywords, location, work mode (remote, hybrid or on-site), date posted, level, words to exclude and sources. Results show a job list beside the full job details. The Hunter mascot narrates the search as it runs.
- **Talk to Hunter:** the Hunter mascot on Find jobs sleeps until you say **"Hey Hunter"** (turn on "Wake on Hey Hunter"), click him, or type. He answers in his speech bubble and out loud, and can run searches, open jobs by number, tailor your CV, build apply kits and update a job's status. The mic button records a voice note. Voice needs Chrome or Safari, and their speech service (Google or Apple) converts your speech to text. Replies use your Claude subscription through one Claude session kept running in the background, so the first words arrive in about 2 seconds and stream in. Hunter speaks each sentence as soon as it arrives, using the browser's voice or, as a fallback, the Mac's `say` voice. He calls you "boss". What you say shows briefly as a caption, then fades away; Hunter answers only in his speech bubble. Saying "bye", "goodnight", "go to sleep", "that's it" and similar puts him back to sleep. Hunter reads your mood and changes his tone: gentle when you're down, calm when you're frustrated, excited for good news. His voice speed and pitch, his face and his bubble colour all follow. Ask him to play music ("play Kesariya on Spotify", "something relaxing on YouTube", "pause", "next song", "louder"). He controls the Spotify Mac app or plays YouTube inside Hunter, and turns the music down while he talks. Optional free Spotify and YouTube keys in Settings let him play the exact song. Pick his voice and the chat model (Haiku by default) in Settings.
- **Apply kit** (on each job): a cover letter you can edit (text and PDF), ready-made answers to common application questions, a checklist of what the post asks applicants to include, interview talking points and a follow-up email. A 4-step bar walks you through applying. **Hunter never submits an application.** You review everything and click submit yourself.
- **Auto-fill application** (Greenhouse, Lever, Ashby, Workable and simple forms): Hunter opens the real form in Chrome, using its own separate profile, and fills your details. He uploads your tailored CV and cover letter and answers questions using only real facts from your CV and **Settings → Your application details**. He highlights anything that needs you in yellow and **stops before Submit**. When the "thank you" page appears after you submit, he marks the job Applied. LinkedIn and Indeed are excluded because they ban automated applying. Say "Hey Hunter, apply to this job" or use the Auto-fill button.
- **Applications:** track each job as Saved, Applied, Interview, Offer or Rejected, and keep notes on it. Seven days after you mark a job Applied, Hunter reminds you to send the follow-up email.
- **Tailored CVs:** every CV Hunter has written, with a PDF preview, the list of changes and the gaps.
- **Settings:** the Claude model, company career pages and optional API keys.

## Setup

1. **CV:** put your `.tex` file in `cv/`, along with any `.cls`, `.sty`, fonts or images it uses. Hunter never edits these files; tailored copies go to `output/`.
2. **Claude:** the `claude` command must be installed and logged in with your subscription. Hunter removes `ANTHROPIC_API_KEY` from its environment so the CLI uses the subscription.
3. **PDFs:** needs [tectonic](https://tectonic-typesetting.github.io). Without it you still get the tailored `.tex`.

## Job sources

| Source | Key | Covers |
|---|---|---|
| Company career pages (Greenhouse, Lever, Ashby, Workable) | none | Any company you add. Defaults include Motive, Careem, Educative and Tajir (Pakistan) plus remote-first companies |
| Remotive, Remote OK, Jobicy, Himalayas | none | Remote |
| Arbeitnow | none | Remote, hybrid, on-site (mostly Europe) |
| Hacker News "Who is Hiring" | none | Remote and on-site startup jobs, updated monthly |
| **JSearch** (LinkedIn, Indeed, Glassdoor… via Google for Jobs) | free RapidAPI key | Remote and on-site in most countries. Free plan ≈ 200 requests a month; each search uses at most 2, cached for 2 hours |
| Adzuna | free key | On-site and remote, about 20 countries |
| Jooble | free key | On-site and remote, including Pakistan |

Add keys and companies on the Settings page. Slow sources are cached for 10 to 60 minutes. Each listing links to the original post and names the board it came from.

## Honesty rule

When Hunter tailors your CV, it rewrites the summary, reorders content and rewords existing points. It never adds experience or skills that aren't already in your CV. If a job asks for something your CV doesn't show, Hunter lists it under **Gaps** instead of adding it.

## Layout

```
server/index.js     HTTP API
server/sources.js   job sources (one adapter per board or ATS)
server/search.js    filtering, location matching, scoring, de-duplication
server/tailor.js    Claude CLI + LaTeX compile + history
server/store.js     settings + application tracker (data/*.json)
public/             UI: app.js (router), views/*, tailor.js, mascot.js, style.css
cv/                 your original CV (never modified)
output/             tailored CVs, one folder per job
data/               your settings and tracker (git-ignored)
```
