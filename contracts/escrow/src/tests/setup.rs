use crate::{Escrow, EscrowClient};
use soroban_sdk::{
    testutils::{Address as _, Ledger as _},
    token::{StellarAssetClient, TokenClient},
    Address, BytesN, Env, Vec,
};

pub const START: u64 = 1_000;
pub const DEADLINE: u64 = 2_000;
pub const TIMEOUT: u64 = 30;

/// A funded client, two agents and an escrow contract, with all signatures mocked.
pub struct World {
    pub env: Env,
    pub escrow: EscrowClient<'static>,
    pub token: TokenClient<'static>,
    pub client: Address,
    pub verifier: Address,
    pub a: Address,
    pub b: Address,
}

impl World {
    pub fn new() -> Self {
        let env = Env::default();
        env.mock_all_auths();
        env.ledger().set_timestamp(START);
        let issuer = Address::generate(&env);
        let asset = env.register_stellar_asset_contract_v2(issuer).address();
        let client = Address::generate(&env);
        StellarAssetClient::new(&env, &asset).mint(&client, &100);
        let id = env.register(Escrow, ());
        World {
            escrow: EscrowClient::new(&env, &id),
            token: TokenClient::new(&env, &asset),
            verifier: Address::generate(&env),
            a: Address::generate(&env),
            b: Address::generate(&env),
            client,
            env,
        }
    }

    pub fn hash(&self, n: u8) -> BytesN<32> {
        BytesN::from_array(&self.env, &[n; 32])
    }

    /// The demo job: $4 / $8 / $8.
    pub fn job(&self) -> u32 {
        self.escrow.create_job(
            &self.client,
            &self.verifier,
            &self.token.address,
            &Vec::from_array(&self.env, [4, 8, 8]),
            &DEADLINE,
            &TIMEOUT,
            &self.hash(1),
        )
    }

    pub fn active_job(&self) -> u32 {
        let id = self.job();
        self.escrow.assign(&id, &self.a);
        id
    }

    pub fn at(&self, time: u64) {
        self.env.ledger().set_timestamp(time);
    }

    pub fn held(&self) -> i128 {
        self.token.balance(&self.escrow.address)
    }
}
