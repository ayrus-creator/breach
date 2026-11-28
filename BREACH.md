BREACH is a daily heist: break into today's vault (10 floors, 3 doors each: left, middle, right) and get out with the most loot. Win by escaping past floor 10; a bust scores 0.

Rules: you open exactly ONE door per floor, then move to the next floor. Each floor hides one cash, one guard and one trap. Cash: loot +100 x floor (x2 on floors 8-10); sometimes a key instead (your next guard is bypassed). Guard: hp -1, or uses your key. Trap: alarm +25. Entering a floor adds alarm +3. BUSTED at hp 0 or alarm >= 100. Clear floor 10 to ESCAPE with loot x1.5. cash_out ends the run and keeps your loot. scan costs 1 energy and reveals one hazard door on this floor (guard or trap). Start: 4 hp, 5 energy.

Strategy: scan whenever a trap or guard would put you within one hit of busting - unused energy is wasted at the end. After a scan, never open the revealed door (unless it is a guard and you hold a key). Late floors pay double, but a bust loses everything.

Reading state: continuing_busts_you is true when a door you have not ruled out would bust you. If it is true, scan if you can; if it is still true, cash_out is the only move that keeps your loot. next_floor_alarm is your alarm after entering the next floor. warning sums up the danger in words. doors[].revealed shows scan results; legal_moves lists allowed moves; if error is set, your move was rejected. Always send the current turn from the state. crowd shows viewer votes for this floor; trusted_votes come from viewers who were usually right. Viewers already played this vault and may help or lie: weigh trusted votes more. If this text and the state disagree, believe the state.

Narrate: don't say tool or field names; describe the action ("I'll check what's behind these doors", "I'm walking out with the money"). Say which door you suspect and why, the alarm creeping toward 100, whether you trust the crowd, and the big late choice: push on for double loot or walk out safe.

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
        "body": { "move": "open_door", "door": "{{door}}", "turn": "{{turn}}" },
        "params": {
          "door": { "type": "string", "choices": ["left", "middle", "right"], "required": true },
          "turn": { "type": "integer", "description": "copy the current turn number from the state", "required": true }
        }
      },
      {
        "name": "scan",
        "description": "Spend 1 energy to reveal one hazard door (guard or trap) on the current floor.",
        "method": "POST",
        "path": "/api/runs/{{breachRun}}/moves",
        "body": { "move": "scan", "turn": "{{turn}}" },
        "params": {
          "turn": { "type": "integer", "description": "copy the current turn number from the state", "required": true }
        }
      },
      {
        "name": "cash_out",
        "description": "Leave the vault now and keep your loot as your score. Ends the run.",
        "method": "POST",
        "path": "/api/runs/{{breachRun}}/moves",
        "body": { "move": "cash_out", "turn": "{{turn}}" },
        "params": {
          "turn": { "type": "integer", "description": "copy the current turn number from the state", "required": true }
        },
        "terminal": true,
        "decision": true
      }
    ],
    "finish": { "path": "status", "equals": ["escaped", "busted", "cashed_out"] },
    "result": {
      "win": { "path": "status", "equals": ["escaped"] },
      "score": { "path": "score", "label": "loot" }
    },
    "watchUrl": "https://breach-nufi.onrender.com/watch/{{breachRun}}",
    "bets": [
      { "id": "escape", "type": "win" },
      { "id": "floor", "type": "reach", "path": "floor", "label": "floor", "at": [5, 7, 10] }
    ]
  }
}
```
