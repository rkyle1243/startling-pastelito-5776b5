# Rig Check website (Netlify only)

Everything runs on Netlify: the pages, one serverless function (`/api`), and the data in **Netlify Blobs**. No outside database, so nothing pauses when usage is low.

- `public/index.html`: crew check-off. No login. Pick a unit, check it, submit.
- `public/admin.html`: admin dashboard (email + password).
- `public/labels.html`: bin label generator.
- `netlify/functions/api.mjs` + `netlify/lib/core.mjs`: the API and storage logic.

## Try it first
Double-click `public/index.html` (Chrome works best). Opened from disk, it runs a demo that saves in that browser only. In the demo, `admin.html` accepts any email.

## Deploy

**Drag-and-drop will not work.** Netlify Drop only uploads static files, so the `/api` function wouldn't run. Use one of these two:

### Option A: GitHub (easiest long term)
1. Make a new private GitHub repo and upload this whole folder (keep the folder layout).
2. Netlify › **Add new project › Import an existing project** › pick the repo. Netlify reads `netlify.toml`. Leave the build settings as they are.
3. Before or right after the first deploy, set up the environment variables (see below), then redeploy.

Every push to GitHub is a production deploy.

### Option B: Netlify CLI from your Mac
```bash
cd Rig_Check_Netlify
npm install
npm install -g netlify-cli
netlify login
netlify deploy --prod      # first time it asks to create or link a project
```

### Environment variables (required once)
Netlify › your project › **Project configuration › Environment variables**:

| Key | Value |
|---|---|
| `ADMIN_EMAIL` | your email |
| `ADMIN_PASSWORD` | a strong password |
| `SESSION_SECRET` | optional. Any long random text. If you leave it out, one is created automatically. |

Redeploy after adding them. The first sign-in with these credentials creates the first admin account. After that, admins are managed in **Admin › Settings**, and you can delete `ADMIN_PASSWORD` from Netlify.

## First admin steps
- **Settings**: set a **crew code**, set your thresholds, add supervisors as admins.
- **Units**: rename, add, mark out of service, and enter the next service mileage. Starts with 881, 882, 883, 886 and 887.
- **Checklist**: adjust targets, hide what you don't carry, tick **Exp** on items to date. **Duplicate as new** for a BLS version.
- **Settings › Download backup** once a month. Blobs has no automatic backups.

## Free plan budget
The free plan includes 300 credits a month. Each production deploy costs 15 credits. Crew checks and page views cost very little. Going over the monthly credits suspends the site until the next month, so don't redeploy many times in one month. Netlify shows your credit use under **Usage**.

## How issues flow
| Crew does | Admin sees |
|---|---|
| Count below target | **Restock** issue. Closes itself when a later check counts it at target. |
| Enters an expired date | **Expired** issue + Expiring report. Closes when a new date is entered. |
| Flags a vehicle item | **Vehicle** issue. Admin resolves it. |
| Flags equipment | **Equipment** issue. Admin resolves it. |
| Flags a medication | **Medication** issue. |
| Reports something already open | No duplicate. The open issue shows "Reported 3×". |

Two crews submitting at the same moment is handled. Saves are checked so neither overwrites the other.

## Notes
- Do not record patient information. Controlled-substance counts stay in your service's official system.
- With no signal, a check saves on the phone and sends automatically when it reconnects.
- Checks and resolved issues older than about 400 days drop out of the dashboard.
- Barlow Condensed font: SIL Open Font License, see `public/assets/OFL.txt`.
