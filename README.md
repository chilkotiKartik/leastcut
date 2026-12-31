<p align="center">
  <a href="https://leastcut.vercel.app"><img src="docs/hero.png" width="100%" alt="LeastCut. Stop the attack. Keep the hospital open. A 3D hospital network with one infected computer in red, two suspected machines in yellow, and four cut cables protecting the patient database and backups."></a>
</p>

<h1 align="center">LeastCut</h1>

<p align="center">
  <b>Finds the few network links to cut, so an attacker cannot reach patient data and doctors can keep working.</b>
</p>

<p align="center">
  <a href="https://leastcut.vercel.app"><b>Open the live app</b></a> &nbsp;|&nbsp;
  <a href="https://leastcut.vercel.app/demo"><b>Try the guest demo</b></a> &nbsp;|&nbsp;
  <a href="https://leastcut.vercel.app/how-it-works"><b>See how it works</b></a>
</p>

<p align="center">
  Built by Team Expresso Depresso for Dunesday, Track 1.<br>
  <sub>The network, attacks, costs and spread chances are simulated.</sub>
</p>

## Watch an attack

<p align="center">
  <img src="docs/attack.gif" width="100%" alt="Recording of the app. The attack spreads from Reception, LeastCut cuts four links, and the attacker's next moves are blocked before they reach critical data.">
</p>

1. Reception is infected. The detector catches it.
2. Billing and Files were in contact with it, so LeastCut suspects them too.
3. A person approves the plan, and four links are cut.
4. Billing turns out to be infected. The detector missed it, but a decoy catches it.
5. The attacker never reaches the patient database.

## The problem

When one computer is infected, the usual answer is to unplug it. But detectors miss quiet infections. If a second machine is already infected, unplugging the first one is not enough.

In the demo network, if Billing is infected too:

| Response | Disruption | Chance critical data is reached |
| :--- | ---: | ---: |
| Isolate the known machine | 21 | **41%** |
| **LeastCut** | **20** | **0%** |

LeastCut blocks more, for slightly less disruption.

## How it reads the network

<p align="center">
  <img src="docs/states.png" width="100%" alt="Four 3D machines: a white healthy computer, a yellow suspected server, a red infected computer and a purple hollow decoy.">
</p>

| State | What it means |
| :--- | :--- |
| **Healthy** | Working normally |
| **Suspected** | At least a 40% chance of infection, from contact with an infected machine |
| **Infected** | Caught by the detector, or by touching a decoy |
| **Decoy** | A fake machine nobody should open. Whoever does is infected |

## How it works

```mermaid
flowchart LR
    A[Detect<br/>unusual machine] --> B[Suspect<br/>its close contacts]
    B --> C[Forecast<br/>where it spreads]
    C --> D[Compare<br/>four responses]
    D --> E{A person<br/>approves}
    E --> F[Cut<br/>the fewest links]
    F --> G[Confirm<br/>with decoys]
    G -. new infection found .-> B
```

| Step | What happens | Code |
| :--- | :--- | :--- |
| **Detect** | Fixed rules, plus how far a machine is from its own normal minute. Every alert gives two reasons. | [`detector.py`](backend/detector.py) |
| **Suspect** | Combines the spread chance of every link an infected machine used. | [`planner.py`](backend/planner.py) |
| **Forecast** | Counts every combination of links on small networks. Samples 4,000 runs on larger ones. | [`planner.py`](backend/planner.py) |
| **Cut** | Finds the minimum cut between infected or suspected machines and critical systems. | [`planner.py`](backend/planner.py) |
| **Approve** | A named person decides. Plans made before the network changed are rejected. | [`incident.py`](backend/incident.py) |
| **Undo** | Every firewall rule comes with an exact undo. Rules are shown, never run. | [`rules.py`](backend/rules.py) |

<details>
<summary><b>The maths</b></summary>
<br>

**Suspicion.** If several infected machines contacted the same one, their chances combine:

$$\text{suspicion} = 1 - \prod_i (1 - \text{chance}_i)$$

Two infected contacts at 50% each give 1 − 0.5 × 0.5 = **75%**.

**The cheapest cut.** Give every link a capacity equal to the disruption of cutting it. Join all infected and suspected machines to one source, and all critical systems to one sink. The minimum cut is the cheapest set of links that separates them. This is a well-known problem with an exact answer, so the plan is the cheapest possible for the costs you set.

</details>

## Does it work?

We ran every response against the same 1,000 random networks of 40 machines. This is how often a critical system was reached:

<p align="center">
  <img src="docs/evidence.png" width="100%" alt="3D bar chart. Critical system reached: do nothing 94%, isolate the infected 34%, isolate all suspects 13%, LeastCut 2%.">
</p>

| Response | Critical system reached | Disruption points | Machines infected |
| :--- | ---: | ---: | ---: |
| Do nothing | 94% | 0 | 17.7 |
| Isolate the infected | 34% | 289 | 7.3 |
| Isolate all suspects | 13% | 584 | 4.9 |
| **LeastCut** | **2%** | **101** | **13.8** |

**The trade-off:** LeastCut protects critical systems, not every computer. More ordinary computers get infected than with isolation, so clean them up straight after the cut.

<details>
<summary><b>How often the detector catches an attack</b></summary>
<br>

| Attack | Loud | Medium | Quiet |
| :--- | ---: | ---: | ---: |
| Spreading attack | 100% | 100% | 1% |
| Password guessing | 100% | 100% | 41% |
| Port scan | 100% | 100% | 7% |

It raised 1.5 false alarms in every 1,000 normal minutes. Quiet attacks usually get past it, which is why LeastCut plans for machines the detector missed.

The containment test assumes 80% of infected machines are found and 3% of healthy ones are wrongly flagged. Rebuild every number with `python -m evaluation.run`.

</details>

## The app

<p align="center">
  <img src="docs/screens.png" width="100%" alt="Three phone screens: a team dashboard, the response screen with the 3D network and options, and the interactive cut planner.">
</p>

- **Rehearse an attack:** spreading attack, password guessing or port scan, on a 3D network you can turn.
- **Compare all four:** replay the same attack against every response.
- **Work as a team:** saved incidents, invite codes, and changes that reach teammates within about five seconds.
- **Set your own costs:** decide what each link is worth, and the plan follows.
- **Keep a record:** an activity log, copyable firewall rules, and a draft CERT-In report for a person to review.
- **Use any screen:** phone, tablet or laptop. Everything also works from lists if 3D is not available.

| Role | Can do |
| :--- | :--- |
| **Admin** | Everything, including people, costs and deletions |
| **Responder** | Start rehearsals and approve plans |
| **Viewer** | Watch incidents and read reports |

<details>
<summary><b>Every page</b></summary>
<br>

| Address | What it is |
| :--- | :--- |
| `/` | Front page |
| `/how-it-works` | Each step explained, with a planner you can try |
| `/evidence` | Measured results |
| `/demo` | The full simulator, no account needed |
| `/signup` | Start a workspace, or join one with an invite code |
| `/login`, `/recover` | Sign in, or reset a password with a recovery code |
| `/app` | Your team's dashboard |
| `/app/respond`, `/app/incidents` | Run a rehearsal, or reopen a saved one |
| `/app/network`, `/app/team` | Link costs, people and roles |
| `/app/activity`, `/app/account` | Who did what, and your own settings |

</details>

## Architecture

<p align="center">
  <img src="docs/architecture.png" width="100%" alt="A 3D computer labelled your browser, joined by a cable to servers labelled the engine, joined to a database.">
</p>

| Part | Built with | Job |
| :--- | :--- | :--- |
| **Your browser** | React 19, TypeScript, Vite, three.js | Draws the pages and the 3D network |
| **The engine** | Python, FastAPI, NetworkX | Detects, forecasts and plans |
| **The database** | Postgres on Supabase | Keeps accounts, teams, incidents and the activity log |

An incident is saved as a list of actions. The engine replays the list to rebuild it, so a restart loses nothing.

```mermaid
sequenceDiagram
    actor R as Responder
    participant B as Browser
    participant E as Engine
    participant D as Database
    R->>B: Approve LeastCut
    B->>E: Action and revision number
    E->>D: Who is this, and what happened so far?
    D-->>E: Name and saved actions
    E->>E: Replay the actions, then apply the plan
    E->>D: Save if nobody else changed it
    D-->>E: Saved, or refused
    E-->>B: New network state
    B-->>R: Four cables are cut
```

<details>
<summary><b>Security</b></summary>
<br>

- Tables cannot be read from outside. The API can only call the `lc_*` database functions, and each one checks the session. Functions that change shared data check the role too.
- Passwords and recovery codes are stored as bcrypt hashes. Session tokens are stored as SHA-256.
- The sign-in cookie is HttpOnly, so page scripts cannot read it.
- Eight wrong tries lock an email for 15 minutes.
- Requests that change account or team data need a header other websites cannot add.

</details>

<details>
<summary><b>Project folders</b></summary>
<br>

```text
leastcut/
├── api/            entry point for Vercel
├── backend/        engine, accounts and API
│   └── tests/      engine and account tests
├── database/       schema.sql, the whole database
├── docs/           pictures in this README
├── evaluation/     the 1,000-network test and its results
└── frontend/
    ├── src/        React and three.js app
    └── dist/       ready-built app
```

</details>

## Run it

You need Python 3.11 or newer. The web app is already built.

```bash
git clone https://github.com/chilkotiKartik/leastcut.git
cd leastcut
python -m venv .venv
source .venv/bin/activate        # Windows: .venv\Scripts\activate
pip install -r requirements.txt
uvicorn backend.main:app
```

Open http://127.0.0.1:8000. The API reference is at `/docs`. The guest demo works offline. Accounts need the database.

<details>
<summary><b>Set up your own database</b></summary>
<br>

1. Create an empty Supabase project, or a Postgres 15+ database with `pgcrypto`.
2. Load `database/schema.sql` once.
3. Set the connection:

| Variable | Use |
| :--- | :--- |
| `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` | Your Supabase project. The publishable key is meant to be public |
| `DATABASE_URL` | Any Postgres server, used instead of Supabase |
| `LEASTCUT_DB` | Optional. Moves the local SQLite record file |

Without these, the app uses the team's own project.

</details>

<details>
<summary><b>Develop, test and deploy</b></summary>
<br>

```bash
pip install -r requirements-dev.txt
python -m pytest                 # set DATABASE_URL to test accounts too

cd frontend
npm install
npm run dev                      # live reload; keep uvicorn running too
npm run build                    # rebuild frontend/dist
```

Change machines, links and spread chances in [`backend/network.json`](backend/network.json).

To deploy, run `npx vercel --prod` in the project folder. [`vercel.json`](vercel.json) holds the setup. There is also a Dockerfile, which has not been tested.

</details>

## Limits

- LeastCut is a simulator. Do not use it as a real security tool.
- A cut is only guaranteed for machines on the infected and suspected list.
- Ordinary computers can still infect each other after a cut.
- The detector is statistical. It is not a trained machine-learning model.
- Passwords are reset with a recovery code, not by email. Someone who loses both cannot get back in to that account.

## Credits

FastAPI, NetworkX, React, three.js, React Three Fiber, Drei, Vite, and the Atkinson Hyperlegible typeface. Graph-based limits on attacker movement are earlier work, including [Chen et al., arXiv 1905.01002](https://arxiv.org/abs/1905.01002).

**AI use:** built with AI assistance.
