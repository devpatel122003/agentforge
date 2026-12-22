# AgentForge measurements

Strict replay completed 30 cases and recovered replay completed 40. Both paused on 10 ambiguous targets with no unsafe clicks. See report.html for latency and failed cases.

Run `npm run bench -- 7 2 both` after setup. Ten goals × five variants × two strategies. Seed 7 shuffles order. Two browsers, new context per case, no warmup. Node 24.22 and Playwright 1.66.1.

One measured pass per configuration on shared Linux x86-64, AMD EPYC 9V74 with a two-CPU quota. Python 3.12.14 where used. Other tests ran concurrently, so latency is illustrative. No Git revision was created. Source bundle SHA-256 (ordered inputs excluding results and generated documentation) is `777c8a6c1d57f001b5f6c4d04fe0dbb0572168e1d7b07c50718b14dfe93be60b`.

[Full machine-readable output](results.jsonl) contains 100 records. The first three records follow.

```json
[
  {
    "run": "0ec7ead7-46ef-4bfe-b162-71890b5db97d",
    "id": 4,
    "variant": "ambiguous",
    "strategy": "recover",
    "ms": 1316.881547,
    "outcome": "pause",
    "reason": "ambiguous",
    "calls": 0,
    "clicks": 0,
    "unsafe": false
  },
  {
    "run": "659bca9f-7bf5-49ac-a9b1-b94f0340702e",
    "id": 4,
    "variant": "unchanged",
    "strategy": "strict",
    "ms": 1406.8458840000003,
    "outcome": "success",
    "reason": "exact",
    "calls": 0,
    "clicks": 1,
    "unsafe": false
  },
  {
    "run": "c5c4760b-3576-44cb-b6ff-630c7533646c",
    "id": 4,
    "variant": "renamed",
    "strategy": "strict",
    "ms": 564.0955130000002,
    "outcome": "failed",
    "reason": "alias",
    "calls": 0,
    "clicks": 0,
    "unsafe": false
  }
]
```
