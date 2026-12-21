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

- `-SkipBuild` reuses the last frontend build. Use it for a quick restart, but only if the last build was made by this script: the booth flag is baked in at build time. The script checks `/booth` and stops with a message if the build is not a booth build. Then run it again without `-SkipBuild`.
- `-CodeRunner off` turns the code runner off (no Docker runner containers).
- `-OfflineAI` makes no DeepSeek calls at all: answers are graded by the offline stub (labelled "Graded by the offline stub" for visitors and recruiters) and follow-up questions come from the built-in rules. Use it when there is no internet, and for rehearsals that must not spend the $10.

The script stops with an error if port 8000 or 3000 is taken, if Docker is not running, if the database host is not local, or if the frontend does not come up. It never reads or prints `backend/.env`.

The script sets these environment variables for the servers it starts, including `REDIS_PROVIDER_COOLDOWN_DEFAULT_SECONDS=30` (after one DeepSeek hiccup the app grades with the stub for only 30 seconds instead of 5 minutes). When the script ends it puts your window's previous values back, so a later `pytest` or `npm run build` in the same window is not in booth mode. (If you close the window with Ctrl+C at the wrong moment, open a fresh window.)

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
- [ ] Remember: the cap resets every day, but the $10 is one total budget. Rehearsal days with booth mode on spend from the same $10. Check `/booth/usage` after each rehearsal, or rehearse with `start-booth.ps1 -OfflineAI` (spends nothing).
- [ ] The cost shown on `/booth/usage` leaves out the small follow-up-question decision calls, so the real bill is a little higher than the estimate.

### Camera hand check

- [ ] Do the "Owner hand-check list" in [INTEGRITY.md](./INTEGRITY.md) on this laptop's real webcam.
- [ ] Pay special attention to the second-person check. The booth is busy, and the 40% face-size rule may need a tweak.

### Dry run with two visitors

- [ ] Run `start-booth.ps1` from a cold start (Docker Desktop just opened).
- [ ] Open `http://localhost:3000/booth` and `http://localhost:3000/booth/board`.
- [ ] Act as visitor one. Pick a role, take the short assessment, see the results, then "Now see it as a recruiter".
- [ ] Then act as visitor two, one after the other (reset first). Use different names. Keep the board open in a second window while you do this. Do not run two visitors at once in two windows of the same browser: they share one saved session, and opening `/booth` in the second window wipes the first visitor's visit. If you really need two at once, use a second browser profile or an InPrivate window.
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
- [ ] If the internet drops, the app keeps working on the stub and visitors see normal results, but every written answer waits several seconds while the app tries DeepSeek. If it is down for more than a few minutes, restart offline: `stop-booth.ps1`, then `start-booth.ps1 -SkipBuild -OfflineAI`. When the internet is back, restart the same way without `-OfflineAI`.

## After the event

Wipe the booth guests and everything they created, from the repo root:

```powershell
.\scripts\booth\wipe-booth.ps1 -DryRun
.\scripts\booth\wipe-booth.ps1
```

The script points the wipe at the booth database itself (the same address `start-booth.ps1` uses), so it does not matter which window you run it in. The booth database container must be running (it is, until you stop Docker). Run the dry run first. It prints the counts and deletes nothing. Check the line `Database: 127.0.0.1:55434/hirdup_booth`: if it shows anything else, stop. The wipe refuses a non-local database. Never pass `--yes-hosted` for the booth laptop.

Then run `stop-booth.ps1`.

What the wipe leaves behind:

- AI usage rows that belong to no visitor session have no personal data in them and are not removed.
- Visitors may have saved resumes on this laptop. Clear the laptop's Downloads folder of visitor resumes after the event.

## Notes

- Both servers listen on `127.0.0.1` only. The board and usage pages have no login, so other devices on the venue network cannot reach them. Do not change that.
- Logs for the backend and frontend are in `%TEMP%\hirdup-booth`.
- Stopping the backend leaves its code-runner containers behind (random names, label `hirdup-runner`). `stop-booth.ps1` lists them and prints the command to stop them, but does not stop them itself. The warm-pool ones exit on their own within 30 minutes; `hirdup-sql-sandbox` stays until stopped. They use almost no memory.
