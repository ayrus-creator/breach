BREACH is a daily heist: break into today's vault (10 floors, 3 doors each: left, middle, right) and get out with the most loot. Win by escaping past floor 10; a bust scores 0, so knowing when to cash out matters.

Rules: every floor hides exactly one cash, one guard and one trap. Cash gives loot +100 x floor (x2 on floors 8-10); on some floors it is a key instead (key = true, your next guard is bypassed). Guard: hp -1, or uses your key. Trap: alarm +25. Each new floor adds alarm +3. BUSTED at hp 0 or alarm >= 100. Clearing floor 10 = ESCAPED with loot x1.5. cash_out ends the run and keeps your loot. scan costs 1 energy and reveals ONE of the two hazard doors on this floor and names it (guard or trap). Start: 4 hp, 5 energy, so you cannot scan every floor. Every human today faced this same vault, sealed before anyone played.

Strategy: early floors pay little, so push on. Read hp and alarm: if one more guard or one more trap would bust you, scan first. After a scan, never open the revealed door (unless it is a guard and you hold a key); pick between the other two. Late floors pay double, but a bust loses everything: with no energy and one hit from busting, cash out.

Reading state: doors[].revealed shows scan results. legal_moves lists what you may do. last_event says what the last door held. Always send the current turn from the state. If error is set, your move was rejected: read it and try again. crowd shows viewer votes for this floor; trusted_votes come from viewers who were usually right. Viewers already played this vault and may help or lie: weigh trusted votes more, never treat votes as certain. If this text and the state disagree, believe the state.

Narrate: which door you suspect and why, the alarm creeping toward 100, what the crowd says and whether you trust them, and the big choice on late floors: push deeper for double loot or cash out safe.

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
