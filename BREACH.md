BREACH — a daily heist. You are breaking into today's vault: 10 floors, 3 doors per floor (left, middle, right). Every human player today faces the exact same vault, sealed on Solana before anyone played. Your job: get as deep as you can and walk out with the most loot.

Behind each floor's doors there is always exactly one of each:
- cash: loot += 100 x floor (x2 on floors 8-10). On some floors it is a key instead: key = true, the next guard you open is bypassed.
- guard: hp -1 (or uses up your key).
- trap: alarm +25.
Entering each new floor adds alarm +3. You are BUSTED (score 0) at hp 0 or alarm >= 100. Clear floor 10 to ESCAPE with loot x1.5. You can cash_out any time and keep your loot.

Moves: open_door(door), scan (costs 1 energy, reveals ONE of the two hazard doors on this floor and names it guard or trap), cash_out (ends the run).

Strategy: you start with 4 hp and 5 energy, so you cannot scan every floor. Read `alarm` and `hp`: when one more trap or one more guard would bust you, scan before choosing. After a scan, never open the revealed door unless it is a guard and you hold a key. Late floors pay double, so pushing on is tempting, but a bust loses everything. Cash out when you are in danger with no energy left. `crowd` (if present) shows viewer votes for this floor; `trusted_votes` are from viewers who were usually right before. Viewers have already played this vault and may be helping you or lying to you. Weigh trusted votes more, and never treat votes as certain.

Narrate: which door you suspect and why, the tension of the alarm meter, what the crowd is telling you and whether you trust them, and the big choice of pushing deeper versus cashing out.

```json
{
  "name": "BREACH",
  "api": {
    "baseUrl": "https://REPLACE-WITH-DEPLOY-URL",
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
        "description": "Open one door on the current floor, resolve what is behind it, and move to the next floor.",
        "method": "POST",
        "path": "/api/runs/{{breachRun}}/moves",
        "body": { "move": "open_door", "door": "{{door}}" },
        "params": { "door": { "type": "string", "choices": ["left", "middle", "right"], "required": true } }
      },
      {
        "name": "scan",
        "description": "Spend 1 energy to reveal one hazard door (guard or trap) on the current floor.",
        "method": "POST",
        "path": "/api/runs/{{breachRun}}/moves",
        "body": { "move": "scan" }
      },
      {
        "name": "cash_out",
        "description": "Leave the vault now and keep your loot as your score. Ends the run.",
        "method": "POST",
        "path": "/api/runs/{{breachRun}}/moves",
        "body": { "move": "cash_out" },
        "terminal": true,
        "decision": true
      }
    ],
    "finish": { "path": "status", "equals": ["escaped", "busted", "cashed_out"] },
    "result": {
      "win": { "path": "status", "equals": ["escaped"] },
      "score": { "path": "score", "label": "loot" }
    },
    "watchUrl": "https://REPLACE-WITH-DEPLOY-URL/watch/{{breachRun}}",
    "bets": [
      { "id": "escape", "type": "win" },
      { "id": "floor", "type": "reach", "path": "floor", "at": [4, 7, 10], "label": "floor" }
    ]
  }
}
```
