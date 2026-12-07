# Booth day checklist

Booth mode lets visitors try HirdUp on one laptop as throwaway guests. This page is the checklist for the day before and the day itself.

## One command

Start everything, from the repo root, in PowerShell:

```powershell
.\scripts\booth\start-booth.ps1
```

If Windows blocks the script (execution policy), run this instead:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\booth\start-booth.ps1
```

It does these steps and prints each one:

1. Starts or reuses the database container `hirdup-booth-postgres` (port 55434, local only).
2. Waits until the database is ready.
3. Runs the migrations.
4. Runs the seeds (demo accounts, question bank, search demo data).
5. Checks the database host is local, then starts the backend on `127.0.0.1:8000`.
6. Builds the frontend, then starts it on `127.0.0.1:3000`.
7. Checks `/health` and `/booth/usage`.
8. Prints the two URLs.

Useful options:

- `-SkipBuild` reuses the last frontend build. Use it for a quick restart.
- `-CodeRunner off` turns the code runner off (no Docker runner containers).

The script stops with an error if port 8000 or 3000 is taken, if Docker is not running, or if the database host is not local. It never reads or prints `backend/.env`.

Stop the backend and frontend:

```powershell
.\scripts\booth\stop-booth.ps1
```

This leaves the database container and its data alone.

## Day before

### Hardware

- [ ] One laptop, charger plugged in, power plan set to never sleep.
- [ ] A TV or monitor on HDMI for the board window.
- [ ] A working webcam and a plain background behind the visitor.
- [ ] Your phone hotspot ready. Use it instead of venue wifi. The only outside service we need is DeepSeek.
- [ ] Docker Desktop installed and set to start with Windows.

### DeepSeek

- [ ] Top up the DeepSeek account.
- [ ] Open the current DeepSeek pricing page and check the prices.
- [ ] Enter the prices in `backend/.env` as `BOOTH_PRICE_INPUT_PER_M` and `BOOTH_PRICE_OUTPUT_PER_M`. They only drive the cost estimate on `/booth/usage`.
- [ ] Check the daily call cap `BOOTH_AI_DAILY_CALL_CAP` in `backend/.env`. When it is reached, the app falls back to the stub so visitors never see an error.

### Camera hand check

- [ ] Do the "Owner hand-check list" in [INTEGRITY.md](./INTEGRITY.md) on this laptop's real webcam.
- [ ] Pay special attention to the second-person check. The booth is busy, and the 40% face-size rule may need a tweak.

### Dry run with two visitors

- [ ] Run `start-booth.ps1` from a cold start (Docker Desktop just opened).
- [ ] Open `http://localhost:3000/booth` and `http://localhost:3000/booth/board`.
- [ ] Act as visitor one. Pick a role, take the short assessment, see the results, then "Now see it as a recruiter".
- [ ] Act as visitor two at the same time in a second window. Use different names.
- [ ] Check both show up on the board with the right score.
- [ ] Press the reset button. Check the next visitor starts clean, with no old answers or drafts.
- [ ] Check `/booth/usage` shows the calls you just made.

## Day of

- [ ] Close OBS, Teams, Zoom and anything else that uses the camera or the CPU.
- [ ] Connect to the phone hotspot.
- [ ] Plug in the TV. Put the board window on it and press F11 for full screen.
- [ ] Run `start-booth.ps1` and wait for the "Ready" step.
- [ ] Open `http://localhost:3000/booth` on the laptop screen.
- [ ] Open `http://localhost:3000/booth/board` on the TV.
- [ ] Do one quick visit yourself, then reset.

## During the event

- [ ] Every hour, open `http://127.0.0.1:8000/booth/usage`. It shows today's AI calls, tokens and estimated cost. Compare it to your budget.
- [ ] If it nears the cap, you can raise `BOOTH_AI_DAILY_CALL_CAP` in `backend/.env` and restart (`stop-booth.ps1`, then `start-booth.ps1 -SkipBuild`).
- [ ] If the screen looks stuck, press the reset button. Do not log in as a demo account.
- [ ] If the internet drops, the app keeps working on the stub. Visitors see normal results.

## After the event

Wipe the booth guests and everything they created:

```powershell
cd backend
.\.venv\Scripts\python.exe -m app.booth.wipe --dry-run
.\.venv\Scripts\python.exe -m app.booth.wipe
```

Run the dry run first. It prints the counts and deletes nothing. The wipe refuses a non-local database unless you pass `--yes-hosted`. Do not pass it for the booth laptop.

Then run `stop-booth.ps1`.

The wipe command is added in a later task. If `app.booth.wipe` is missing, that task is not done yet.

## Notes

- Both servers listen on `127.0.0.1` only. The board and usage pages have no login, so other devices on the venue network cannot reach them. Do not change that.
- Logs for the backend and frontend are in `%TEMP%\hirdup-booth`.
- Killing the backend hard can leave code-runner containers named `hirdup-runner*`. `stop-booth.ps1` lists them but does not remove them.
