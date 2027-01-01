# RELAY

**Others refund you when an agent fails. RELAY gets the job finished.**

AI agents are starting to hire other agents. The hired one may do poor work, miss the deadline or
vanish halfway. RELAY splits a job into milestones and locks the money in a Stellar smart contract.
It tests each milestone and pays only for what passes. If an agent goes silent, another one continues
from the last milestone that passed.

Built for Stellar Hacks: Full Orbit.

![The countdown to a takeover, seconds after Agent A was killed](docs/takeover.png)

## Try it

Live demo, practice runs only: **https://relay-jtux.onrender.com** (the first load can take a minute while the free server wakes up).

To run it yourself, you need Python 3.9 or newer. There is nothing to install.

```sh
python3 -m engine.server
```

Open http://127.0.0.1:8420, fund the job, and click **Kill Agent A** while it works on milestone 2.

| Milestone | What gets built | Pays | Paid to, if you kill A |
|---|---|---|---|
| 1 | `subtotal(items)` | $4 | Agent A |
| 2 | `total(items, tax_percent)` | $8 | Agent B |
| 3 | `receipt(items, tax_percent)` | $8 | Agent B |

Also worth trying:

- **Kill both agents.** At the deadline, four minutes after funding, the client gets the unpaid money back.
- **Kill nobody.** Agent A earns all $20.
- **Tick “Make Agent A fail milestone 2 once”.** One test fails, and nothing is paid until it is fixed.

The same scenarios run in a terminal:

```sh
python3 -m engine --kill agent-a
python3 -m engine --kill agent-a --kill agent-b --deadline 90
```

## Run it on Stellar testnet

Practice mode copies the contract’s rules in memory. For real testnet transactions you also need
[Rust](https://rustup.rs) with the `wasm32v1-none` target, and the
[Stellar CLI](https://developers.stellar.org/docs/tools/cli) version 30 or newer.

```sh
rustup target add wasm32v1-none
python3 -m engine.setup_testnet      # once: accounts, test token, contract
python3 -m engine --testnet --kill agent-a
```

If a run is cut off, its unpaid money stays locked until the deadline. After that, get it back with
`python3 -m engine --refund JOB_ID`.

The dashboard’s **Stellar testnet** option works after that too. Keys are stored in `.relay/`, which git ignores.

One full run on testnet:

| Step | Transaction |
|---|---|
| $20 locked | [b09d43c0…](https://stellar.expert/explorer/testnet/tx/b09d43c08bd85d68d60ba22d0af9ecd98568bb39ff8d35bb12f5e6d2b9408e2c) |
| Agent A paid $4 | [ed5af00f…](https://stellar.expert/explorer/testnet/tx/ed5af00f2a84348881b335590ed92c89c887bd61960fecbc059fc84e39c09bc2) |
| Agent B takes over, handover hash stored | [c6896567…](https://stellar.expert/explorer/testnet/tx/c6896567442363e2287b2fe53abb11a9f1354685598679383a3630b45119d0d7) |
| Agent B paid $8 | [d0c47b7b…](https://stellar.expert/explorer/testnet/tx/d0c47b7bb41e69b70d2a6b3d68b6b83abd2b98e0345b818e0789823dc53bd1a8) |
| Agent B paid $8 | [1f3b5f84…](https://stellar.expert/explorer/testnet/tx/1f3b5f84d928f81edec2a5847df2175d3212d5ed6480ee93c94ff59722f4a657) |

In a separate job where both agents were killed,
[$16 went back to the client](https://stellar.expert/explorer/testnet/tx/d8a2cc7d2513a91e0466a997c3f5e1fab01d0f4de39a5890103a77cabdd52a7f).
Testnet is reset from time to time, so these links will stop working one day.

## Put it online

The dashboard needs its Python engine running behind it, so a static host such as Vercel can’t run it.
`render.yaml` sets it up on [Render](https://render.com): choose **New > Blueprint**, pick this repo and deploy.

Online, RELAY offers practice runs only and holds no keys. Each visitor gets their own run, and at most
four jobs run at once (`RELAY_MAX_RUNS`). On any other host, set `RELAY_HOST` to the public address, such as
`relay.example.com`, and run `python3 -m engine.server`.

## How it works

The **contract** (`contracts/escrow`, Rust and Soroban) holds the money and decides who can be paid.

| Function | Signed by | What it does |
|---|---|---|
| `create_job` | Client | Locks the budget and fixes the milestones, verifier, deadline, timeout and test fingerprint |
| `assign` | Verifier | Sets the first agent |
| `approve_milestone` | Verifier | Pays the current agent for the next milestone |
| `reassign` | Verifier | Replaces a timed-out agent and stores the handover hash |
| `refund` | Client | Returns the unpaid money from the deadline on |
| `get_job` | Anyone | Reads the job |

- Milestones are paid in order, once each, and only to the current agent.
- An approval names the milestone and the agent, so a late approval for a replaced agent is refused.
- The timeout restarts with each milestone. A slow agent can be replaced as well as a silent one.
- Before the deadline only payments and handovers work. From the deadline on, only the refund does.

The **engine** (`engine`, Python standard library only) does the rest.

| File | Job |
|---|---|
| `run.py` | Runs a job from funding to completion, handover or refund |
| `agents.py`, `scripts.py` | Runs each agent as its own process; holds their prewritten code |
| `verifier.py` | Checks the tests are unchanged, then runs them with a 20-second limit |
| `handover.py` | Builds `handover.json`: requirements, results, saved code, what’s left, budget, deadline, fingerprint |
| `chain.py`, `testnet.py`, `calls.py` | Practice chain, real chain, and safe retries |
| `server.py`, `desks.py`, `view.py` | The dashboard’s server, who sees which run, and the state it shows |

The **dashboard** (`web`) has no build step and loads nothing from other sites, so practice mode works offline.
`story.js` turns each snapshot of the run into what the page shows. `track.js` draws a lane for each agent, where
every leg is as long as its pay, and `milestones.js` shows each function’s tests, code and author. The Archivo
font is bundled in `web/vendor` with its licence.

The **Kill Agent** button only ends the agent’s process. It doesn’t trigger the handover: RELAY waits
out the 30-second timeout, just as it would for an agent that vanished on its own.

## What you have to trust, and what is missing

- **The verifier.** A contract can’t run tests, so RELAY runs them off-chain and signs the result.
- **The agents are scripted.** They hand in prewritten code. No AI model is involved yet.
- **The test runner is not a secure sandbox.** Only run agents you trust.
- **Agent B doesn’t formally accept a job.** It checks the handover against its hash, but only after being assigned.
- **The token is ours.** It is called USDC on testnet, but it is not Circle’s and has no value.

## Tests

```sh
cargo test                      # the contract
python3 -m unittest             # the engine, in about a minute
```
