# LeastCut

LeastCut finds the cheapest set of network links to cut during an attack, so the attacker cannot reach critical systems and the hospital keeps working. It also plans for infected machines the detector has missed.

Team Expresso Depresso, Dunesday Track 1. **The network, attacks, costs and spread chances are simulated.**

## Run it

You need Python 3.11 or newer. The web interface is already built in `frontend/dist`.

```bash
python -m venv .venv
source .venv/bin/activate        # Windows: .venv\Scripts\activate
pip install -r requirements.txt
uvicorn backend.main:app
```

Open http://127.0.0.1:8000. The API reference is at `/docs`. The guest demo works offline. Accounts need the database (below).

## Pages

| Address | What it is |
| --- | --- |
| `/` | Front page |
| `/how-it-works` | Each step explained, with a cut planner you can try |
| `/evidence` | Measured results |
| `/demo` | The full simulator, no account |
| `/signup`, `/login`, `/recover` | Start a workspace or join one with an invite code, sign in, reset a password with a recovery code |
| `/app` | Your team's incidents, then costs, team, activity and account |

Roles: **admins** manage people and costs, **responders** run incidents, **viewers** only watch.

## Database

Accounts and incidents live in Postgres (Supabase). Load `database/schema.sql` once into an empty project. Then set `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` (the public publishable key), or `DATABASE_URL` for any Postgres 15+ server with `pgcrypto`. The defaults point at the team's own project.

Tables cannot be read from outside. The API can only call the `lc_*` functions, and each one checks the session and role itself. Passwords and recovery codes are bcrypt hashes, session tokens are stored as SHA-256, the cookie is HttpOnly, and eight wrong tries lock an email for 15 minutes.

**Compare all four:** after the attack finishes, one button replays it against every response.

**Guided demo:** choose *Play guided demo* on the start screen. It plays the whole story with captions.

## Develop

```bash
pip install -r requirements-dev.txt
python -m pytest                      # engine tests; set DATABASE_URL to test accounts too
python -m evaluation.run              # rebuild the comparison shown under Evidence
cd frontend && npm install
npm run dev                           # live reload; keep uvicorn running too
npm run build                         # rebuild frontend/dist
```

`docker build -t leastcut . && docker run -p 8000:8000 leastcut` should also work. The Dockerfile has not been tested.

## Deploy

Live at https://leastcut.vercel.app. `vercel.json` and `api/index.py` hold the setup: Vercel builds the web app and runs the Python API in Mumbai. From a computer, run `npx vercel --prod` in this folder.

## How it works

1. **Detect** (`backend/detector.py`). Fixed rules, plus how far a machine is from its own normal minute. Every alert gives two reasons.
2. **Suspect** (`backend/planner.py`). A contacted machine's chance of infection combines the spread chance of each link used. At 40% or more it is suspected.
3. **Forecast.** Counts every combination of working links exactly on small networks, and samples 4,000 runs on larger ones.
4. **Cut.** A minimum cut separates all infected and suspected machines from critical systems. Link capacity is disruption cost.
5. **Approve.** A named person approves. Plans made before the network changed are rejected.
6. **Confirm.** A full connection to a decoy marks the source as infected, even if the detector missed it.
7. **Undo.** Every firewall rule has an exact undo. Rules are displayed, never executed.

## Settings

Edit machines, links, costs and spread chances in `backend/network.json`. Set `LEASTCUT_DB` to move the SQLite record file.

## Limits

- A cut is only guaranteed for the machines on the infected and suspected list.
- LeastCut protects critical systems, not every computer. Ordinary PCs can still infect each other.
- The detector is statistical. It is not a trained machine-learning model.
- Very quiet attacks are usually missed by the detector. See Evidence for measured rates.
- The web app sends its action history with each request (`/api/act`), so any server copy can answer and a restart loses nothing. Actions are also recorded in SQLite, which is temporary on Vercel.
- The `/api/state` family of session endpoints is for a single server and is switched off on Vercel.
- Passwords are reset with a recovery code, not by email. Someone who loses both cannot get back in.
- It is a simulator. Do not use it as a real security tool.

## Differences from the PRD

Not built: Random Forest, Isolation Forest, SHAP and Auto mode.
Changed: `/api/plans/approve` and `/api/plans/undo` replace the per-plan URLs, and `/api/state` returns the network, alerts and forecast together.

## Credits

FastAPI, NetworkX, React, three.js, React Three Fiber, Drei, Vite, and the Atkinson Hyperlegible typeface. Graph-based limits on attacker movement are earlier work, including Chen et al., arXiv 1905.01002.

**AI use:** built with AI assistance.
