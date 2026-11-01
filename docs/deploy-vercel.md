# Deploying Resolver to Vercel

One Vercel project serves both halves on one address, so the browser only ever
talks to one origin (no CORS, and the refresh cookie stays first-party):

```
https://<project>.vercel.app/            → frontend/  (Vite build, static)
https://<project>.vercel.app/api/...     → backend/   (Django, a Vercel Function)
```

| Piece                  | Where it runs                                   |
| ---------------------- | ----------------------------------------------- |
| Web app                | Vercel, `web` service (`vercel.json`)           |
| API                    | Vercel, `api` service, Python 3.14              |
| Database               | Neon Postgres                                   |
| Ticket attachments     | Vercel Blob, **private** store                  |
| Escalation check (15 min) | GitHub Actions, `.github/workflows/escalations.yml` |

Attachments have no public address. The API hands each viewer a signed link
that expires after `ATTACHMENT_LINK_MAX_AGE` seconds (2 hours by default); see
`backend/apps/tickets/attachment_links.py`.

## 1. Database (Neon)

1. Neon Console → **New project**, name it `resolver`, pick the region nearest
   your users (e.g. AWS Europe / Frankfurt for Kenya).
2. **Connect** → copy the **pooled** connection string (host contains
   `-pooler`). This is `DATABASE_URL` everywhere below.

## 2. Vercel project

1. vercel.com → **Add New → Project** → import `JeremyWarui/Resolver_HelpDesk`.
2. Leave **Root Directory** as the repository root. Vercel reads `vercel.json`
   and sets the framework to **Services**.
3. Before the first deploy, add these **Environment Variables** (Production and
   Preview). The backend refuses to start, and the build fails, without the
   first two.

| Name                   | Value                                                         |
| ---------------------- | ------------------------------------------------------------- |
| `SECRET_KEY`           | a long random string (`python -c "import secrets; print(secrets.token_urlsafe(50))"`) |
| `DATABASE_URL`         | the Neon pooled connection string                             |
| `DEBUG`                | `False`                                                       |
| `ALLOWED_HOSTS`        | `.vercel.app` (add your own domain later, comma-separated)    |
| `CSRF_TRUSTED_ORIGINS` | `https://<project>.vercel.app`                                |
| `CORS_ALLOWED_ORIGINS` | `https://<project>.vercel.app`                                |
| `FRONTEND_URL`         | `https://<project>.vercel.app` (used in email links)          |
| `NUM_PROXIES`          | `1`                                                           |
| `EMAIL_HOST` …         | optional; without it no email is sent (see `backend/.env.example`) |

4. **Settings → Functions → Region**: choose the region your Neon database is
   in (Frankfurt, `fra1`, for an AWS Frankfurt database). Every API request
   talks to the database several times, so the two must sit together.
5. **Deploy.**

## 3. Attachment storage (Vercel Blob)

1. In the project → **Storage → Create → Blob**, access **Private**, connect it
   to the project (all environments). This adds `BLOB_READ_WRITE_TOKEN`.
2. **Redeploy** so the API picks it up. Until it is set, uploads fail on Vercel.

## 4. Schema and demo data

Run once from your machine, pointed at Neon (PowerShell, in `backend\`):

```powershell
$env:DATABASE_URL = "<Neon connection string>"
$env:SECRET_KEY = "<same SECRET_KEY as Vercel>"
$env:BLOB_READ_WRITE_TOKEN = "<Vercel → Settings → Environment Variables → BLOB_READ_WRITE_TOKEN>"
$env:SEED_DEFAULT_PASSWORD = "<demo password for every seeded account>"
python manage.py migrate
python manage.py seed
```

`BLOB_READ_WRITE_TOKEN` makes the seed's sample photos land in Blob rather than
on your disk. Re-run `migrate` (same variables) whenever new migrations ship.

## 5. Escalation check (GitHub Actions)

Repository → **Settings → Secrets and variables → Actions → New repository
secret**: add `DATABASE_URL`, `SECRET_KEY` and `FRONTEND_URL`, plus the `EMAIL_*`
values if email is configured. Then **Actions → Escalation check → Run
workflow** once to confirm it works; the admin's SLA Rules page shows the run.

It then runs every 15 minutes. GitHub can start runs a few minutes late, and
pauses schedules in a repository with no commits for 60 days (re-enable from
the Actions tab).

## 6. Your own address (optional)

Project → **Settings → Domains** → add e.g. `helpdesk.example.com` and create
the CNAME record Vercel shows. Then add the domain to `ALLOWED_HOSTS`, and its
`https://` origin to `CSRF_TRUSTED_ORIGINS`, `CORS_ALLOWED_ORIGINS` and
`FRONTEND_URL` (Vercel and the GitHub secret), and redeploy.

## Things to know

- **Plan.** Vercel's Hobby plan is for personal, non-commercial use. It suits a
  demo or pilot; an institution running it for staff should be on Pro, or host
  on its own server (the Windows/IIS path this repo also supports).
- **First request after a quiet spell** can take a few seconds while the
  function and the Neon database wake up.
- **Limits on free tiers:** Blob 1 GB storage; Neon 0.5–1 GB per project.
- **Data location.** Staff names, emails and phone numbers are stored with
  Vercel and Neon outside Kenya; confirm that is acceptable before real use.
