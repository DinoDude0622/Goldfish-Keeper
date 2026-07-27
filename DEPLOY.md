# Put Goldfish Keeper Simulator on the public internet

This guide gets the game live at **https://goldfishkeepersimulator.com**.

I (the coding assistant) prepared the app for hosting. **Only you** can finish the account / payment / DNS steps below.

## What is already done in this project

- Production-ready Node server (`npm start`)
- Health check: `GET /api/health`
- Custom domain support (`SITE_DOMAIN=goldfishkeepersimulator.com`)
- Persistent save folder via `DATA_DIR` (for Render disk)
- `render.yaml` blueprint for [Render](https://render.com)
- `Dockerfile` if you prefer Railway / Fly / a VPS

## What only you can do (about 20–40 minutes)

### A. Buy / own the domain

1. Buy **goldfishkeepersimulator.com** if you do not already own it.
2. Keep that registrar account open (Namecheap, Cloudflare, Google Domains, etc.).

### B. Put the code on GitHub

1. Install Git if needed: https://git-scm.com/download/win
2. Create a free GitHub account: https://github.com/signup
3. Create a new **private** repository named `GoldfishKeeperSimulator`.
4. In PowerShell, from this folder:

```powershell
cd C:\GoldfishKeeperSimulator
git init
git add .
git commit -m "Deploy Goldfish Keeper Simulator"
git branch -M main
git remote add origin https://github.com/YOUR_USERNAME/GoldfishKeeperSimulator.git
git push -u origin main
```

Replace `YOUR_USERNAME` with your GitHub username.

### C. Deploy on Render (recommended)

1. Go to https://render.com and sign up (GitHub login is easiest).
2. Click **New** → **Blueprint**.
3. Connect the `GoldfishKeeperSimulator` repo.
4. Render reads `render.yaml` and creates the web service + 1 GB disk.
5. Click **Apply**.
6. Wait until the service is **Live**.
7. Open the temporary URL Render gives you (like `https://goldfish-keeper-simulator.onrender.com`) and confirm login works.

**Cost note:** The blueprint uses a **Starter** plan so the site does not fall asleep. Free Render web services sleep after idle time.

### D. Attach goldfishkeepersimulator.com

1. In Render → your web service → **Settings** → **Custom Domains**.
2. Add `goldfishkeepersimulator.com` (and `www.goldfishkeepersimulator.com` if you want).
3. Render shows DNS records (usually a CNAME or A record).
4. At your domain registrar, add exactly those records.
5. Wait until Render shows the domain as verified / TLS active.
6. Visit **https://goldfishkeepersimulator.com**.

### E. Optional: show up in Google

1. Go to https://search.google.com/search-console
2. Add the domain property `goldfishkeepersimulator.com`
3. Verify via DNS TXT record
4. Request indexing for `https://goldfishkeepersimulator.com/`

## After it is live

Share this link:

**https://goldfishkeepersimulator.com**

Anyone can open it in a browser. Google listing takes days/weeks; sharing the link works immediately.

## If something breaks

- Check Render **Logs** for crashes
- Confirm `/api/health` returns `{"ok":true,...}`
- Confirm the disk is mounted at `/var/data` so accounts survive redeploys
- Local play still works with `npm start` → http://localhost:3847

## Want me to continue?

Once Git is installed and you have a GitHub repo URL, tell me:

1. Your GitHub repo URL
2. Whether the domain is already purchased

Then I can help with the exact git commands / DNS record values from your host dashboard.
