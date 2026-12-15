BREACH is a heist: break into a vault (10 floors, 3 doors each: left, middle, right) and get out with the most loot. Every run is a fresh vault, so nothing from an earlier run tells you where the doors are. A run is won by escaping past floor 10; a bust scores 0.

This is a nonstop heist: when a run ends there's a short break showing your score, then a fresh vault starts automatically. Recap the run during the break, then keep playing. During the break the status is "intermission": use wait until the new vault opens (next_run_in counts down). Your stream score is the total loot of all runs; one escape wins the stream. During a run nothing happens until you move.

Rules: open ONE door per floor, then move up. Each floor hides one cash, one guard, one trap. Cash: loot +100 x floor (x2 on floors 8-10), sometimes a key instead (next guard bypassed). Guard: hp -1 or uses your key. Trap: alarm +25. Each new floor: alarm +3. BUSTED at hp 0 or alarm 100. Clear floor 10 to ESCAPE with loot x1.5. cash_out ends the run and keeps your loot. scan (1 energy) reveals one hazard door. Start: 4 hp, 5 energy.

Strategy: floors 1-4 are cheap and usually safe: don't scan there unless hp is 1 or alarm is 70+, just pick a door. Save scans for floors 5-10, where cash is worth more and mistakes hurt. Never cash out while continuing_busts_you is false and you have scans left: keep climbing. Cash out only when continuing_busts_you is true and you can't scan, or on floor 8+ if one more hit would bust you. Exception: on floors 5-7 with only one deadly door (1 in 3), keep climbing. The best runs reach floor 7+; escaping pays x1.5. After a scan, never open the revealed door.

Reading state: session shows the run number, total loot, best score and escapes so far; last_result is the run that just ended. advice is a one-line tip for this floor that follows this strategy ("safe floor — just pick a door", "one more hit busts you — scan before choosing", "... cash out"); follow it unless you have a reason. continuing_busts_you is true when a door you haven't ruled out would bust you. warning explains the danger. doors[].revealed shows scan results. crowd shows viewer votes; trusted_votes come from viewers who were usually right, and viewers may lie. If this text and the state disagree, believe the state.

Narrate: never say field or tool names. Say which door you suspect and why, the alarm creeping up, whether you trust the crowd, and the big late choice: push on for the x1.5 escape or walk out with the money.

```json
{
  "name": "BREACH",
  "api": {
    "baseUrl": "https://breach-nufi.onrender.com",
    "start": {
      "method": "POST",
      "path": "/api/runs",
      "body": { "player": "{{callsign}}", "mode": "byte" },
      "save": { "breachRun": "run_id", "playToken": "play_token" }
    },
    "auth": { "header": "Authorization", "value": "Bearer {{playToken}}" },
    "state": { "method": "GET", "path": "/api/runs/{{breachRun}}" },
    "actions": [
      {
        "name": "open_door",
        "description": "Open one door on the current floor, take what is behind it, and move to the next floor.",
        "method": "POST",
        "path": "/api/runs/{{breachRun}}/moves",
        "body": { "move": "open_door", "door": "{{door}}" },
        "params": {
          "door": { "type": "string", "choices": ["left", "middle", "right"], "required": true }
        }
      },
      {
        "name": "scan",
        "description": "Spend 1 energy to reveal one hazard door (guard or trap) on the current floor.",
        "method": "POST",
        "path": "/api/runs/{{breachRun}}/moves",
        "body": { "move": "scan" },
        "params": {}
      },
      {
        "name": "cash_out",
        "description": "Leave the vault now and bank your loot. Ends this run; a fresh vault follows after a short break.",
        "method": "POST",
        "path": "/api/runs/{{breachRun}}/moves",
        "body": { "move": "cash_out" },
        "params": {},
        "decision": true
      },
      {
        "name": "wait",
        "description": "Pass a turn. Use it during the break between runs, until the next vault opens.",
        "method": "POST",
        "path": "/api/runs/{{breachRun}}/moves",
        "body": { "move": "wait" },
        "params": {}
      }
    ],
    "finish": { "path": "status", "equals": ["session_over"] },
    "result": {
      "win": { "path": "escaped_once", "equals": [true] },
      "score": { "path": "total_loot", "label": "total loot" }
    },
    "watchUrl": "https://breach-nufi.onrender.com/watch/{{breachRun}}",
    "bets": [
      { "id": "escape", "type": "win" },
      { "id": "floor", "type": "reach", "path": "best_floor", "label": "best floor", "at": [5, 7, 10] }
    ]
  }
}
```
