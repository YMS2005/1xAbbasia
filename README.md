# 1xAbbasia

A private, fake-points betting house for friends. **The House** (admin) posts
announcements and opens bets. **Guests** stake fake points on the listed
participants. Payouts are **parimutuel**: every stake goes into one pot and
whoever backed the winning participant splits the pot in proportion to their
stake.

No real money, no cash-out — just points and bragging rights.

## Features

- Bilingual interface (English / Arabic) with a one-click RTL toggle.
- Announcements with **urgent** and **pinned** states, plus a live urgent strip.
- Football bets are forced to be urgent announcements — server-side rule.
- Parimutuel pools with live multipliers, share bars and an estimated payout.
- Auto-locking when the closing time passes, manual lock, settle, cancel/refund.
- Wallet with a daily top-up, full transaction history and per-bet results.
- Leaderboard ranked by points, wins and net profit.
- The House console: overview stats, create/manage bets, announcements,
  player management (points adjustment, password reset, promote/demote).
- Works on phones: responsive layout with a bottom navigation bar.

## Run it locally (Windows)

```bat
start.bat
```

or manually:

```bat
python -m pip install -r requirements.txt
python app.py
```

Then open <http://localhost:5000>.

On first run the database is created at `data/abbasia.db` and the admin account
is printed in the console:

| Username | Password    |
| -------- | ----------- |
| `house`  | `house1234` |

Change the password from **The House → Players → Password** after signing in.

### Let friends on your Wi-Fi join

`app.py` listens on `0.0.0.0:5000`. Find your local IP:

```powershell
ipconfig
```

and share `http://<your-ip>:5000` — for example `http://192.168.1.20:5000`.

## Configuration

Set environment variables before starting:

| Variable          | Default      | Meaning                                  |
| ----------------- | ------------ | ---------------------------------------- |
| `PORT`            | `5000`       | HTTP port                                |
| `HOST`            | `0.0.0.0`    | Bind address                             |
| `STARTING_POINTS` | `1000`       | Points every new guest receives          |
| `DAILY_BONUS`     | `100`        | Daily top-up amount                      |
| `ADMIN_USERNAME`  | `house`      | Seeded admin username (first run only)   |
| `ADMIN_PASSWORD`  | `house1234`  | Seeded admin password (first run only)   |
| `ADMIN_NAME`      | `The House`  | Seeded admin display name                |
| `SECRET_KEY`      | random       | Overrides `data/secret_key`              |
| `DATA_DIR`        | `./data`     | Where the database and secret key live   |
| `DB_PATH`         | `data/abbasia.db` | Explicit database path              |

## Deploying online

The repo includes a `Procfile`:

```
web: gunicorn app:app
```

1. Push the folder to a Git host (Render, Railway, Fly.io, PythonAnywhere…).
2. Set `SECRET_KEY` to a long random string.
3. **Attach a persistent disk** mounted at `/data` and set
   `DATA_DIR=/data` (SQLite must survive restarts).
4. Set `ADMIN_USERNAME` / `ADMIN_PASSWORD` for the first boot.
5. Start command: `gunicorn app:app` (already in the Procfile).

SQLite is fine for a group of friends. For anything bigger, swap the queries in
`app.py` for Postgres.

## Payout rules

- All stakes on a bet form one pot.
- After settlement, each winning bet receives
  `floor(pot × stake / total_winning_stake)` points.
- Leftover points from rounding go to the largest remainders (deterministic).
- If **nobody** backed the winning participant, every stake is refunded.
- Cancelling a bet (`void`) refunds every stake in full.
- A bet can be settled at any time before or after its closing time; after
  settling it can never be settled again.

## Project structure

```
app.py                 Flask app: schema, REST API, settlement engine
requirements.txt       Python dependencies
start.bat              Windows one-click start
Procfile               Deployment start command
static/index.html      App shell
static/css/style.css   Design system, responsive + RTL
static/js/i18n.js      EN/AR strings + language switch
static/js/core.js      Helpers, state, API client, modals, toasts
static/js/chrome.js    Header, nav, router, data loaders, polling
static/js/views.js     Public views: home, bets, detail, bet slip, wallet…
static/js/admin.js     The House console
static/js/events.js    Event handlers + boot
data/                  SQLite database + secret key (git-ignored)
```

## API sketch

| Method | Path                                    | Who   |
| ------ | --------------------------------------- | ----- |
| POST   | `/api/auth/register`                    | all   |
| POST   | `/api/auth/login` / `/api/auth/logout`  | all   |
| GET    | `/api/me`                               | all   |
| GET    | `/api/markets` · `/api/markets/<id>`    | all   |
| POST   | `/api/markets/<id>/bet`                 | guest |
| GET    | `/api/my/bets` · `/api/wallet/history`  | guest |
| POST   | `/api/wallet/daily`                     | guest |
| GET    | `/api/announcements` · `/api/leaderboard` | all |
| POST   | `/api/admin/markets`                    | House |
| POST   | `/api/admin/markets/<id>/lock|settle|void` | House |
| DELETE | `/api/admin/markets/<id>`               | House |
| POST   | `/api/admin/announcements`              | House |
| PATCH  | `/api/admin/announcements/<id>`         | House |
| DELETE | `/api/admin/announcements/<id>`         | House |
| GET    | `/api/admin/users` · `/api/admin/stats` | House |
| POST   | `/api/admin/users/<id>/points|password|role` | House |

Errors return `{"error": "<code>"}`; the client translates them.
