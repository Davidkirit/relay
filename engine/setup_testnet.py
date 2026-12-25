"""Creates testnet accounts and a test token, then deploys the escrow contract.

Run once:  python3 -m engine.setup_testnet
The token is called USDC but RELAY issues it. It is not Circle's and has no value.
"""
import json
from concurrent.futures import ThreadPoolExecutor

from engine.chain import ChainError
from engine.testnet import CONFIG, HOME, ROOT, UNITS, stellar

NAMES = ["issuer", "client", "verifier", "agent-a", "agent-b"]
WASM = ROOT / "target/wasm32v1-none/release/escrow.wasm"
NET = ("--network", "testnet")


def make_account(name):
    if not (HOME / "identity" / f"{name}.toml").exists():
        stellar("keys", "generate", name)
    address = stellar("keys", "address", name)[0]
    try:
        stellar("keys", "fund", name, *NET)
    except ChainError as error:  # Already funded is fine; anything else shows up below.
        print(f"  funding {name}: {str(error)[-120:]}")
    print(f"  {name}: {address}")
    return address


def main():
    if CONFIG.exists():
        raise SystemExit(f"Already set up. Delete {CONFIG} to start over.")
    HOME.mkdir(mode=0o700, exist_ok=True)
    (HOME / "config.toml").write_text("[settings]\ndotenv_parent_resolution = false\n")
    if not WASM.exists():
        print("Building the contract…")
        stellar("contract", "build", timeout=900)

    print("Creating accounts…")
    with ThreadPoolExecutor() as pool:
        addresses = dict(zip(NAMES, pool.map(make_account, NAMES)))
    asset = f"USDC:{addresses['issuer']}"

    print("Creating the test token…")
    # An account must opt in before it can hold an asset.
    with ThreadPoolExecutor() as pool:
        list(pool.map(
            lambda name: stellar("tx", "new", "change-trust", "--source-account", name,
                                 "--line", asset, *NET),
            ["client", "agent-a", "agent-b"],
        ))
    token = stellar("contract", "id", "asset", "--asset", asset, *NET)[0]
    try:
        stellar("contract", "asset", "deploy", "--asset", asset,
                "--source-account", "issuer", *NET)
    except ChainError as error:  # Fine on a re-run; minting fails if it isn't there.
        print(f"  token contract: {str(error)[-120:]}")
    stellar("contract", "invoke", "--id", token, "--source-account", "issuer", *NET,
            "--send=yes", "--", "mint", "--to", addresses["client"],
            "--amount", str(100_000 * UNITS))

    print("Deploying the escrow contract…")
    contract = stellar("contract", "deploy", "--wasm", str(WASM),
                       "--source-account", "verifier", *NET)[0]
    CONFIG.write_text(json.dumps(
        {"contract": contract, "token": token, "addresses": addresses}, indent=2))
    print(f"Done.\n  token:    {token}\n  contract: {contract}")


if __name__ == "__main__":
    main()
