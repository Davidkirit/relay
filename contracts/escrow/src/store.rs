//! Reading and saving jobs, and the checks most calls share.

use crate::types::{Error, Job, Key, Status};
use soroban_sdk::Env;

const DAY_IN_LEDGERS: u32 = 17_280;
const TTL_THRESHOLD: u32 = 30 * DAY_IN_LEDGERS;
const TTL_EXTEND_TO: u32 = 60 * DAY_IN_LEDGERS;

pub fn load(env: &Env, id: u32) -> Result<Job, Error> {
    env.storage().persistent().get(&Key::Job(id)).ok_or(Error::JobNotFound)
}

pub fn save(env: &Env, id: u32, job: &Job) {
    let key = Key::Job(id);
    env.storage().persistent().set(&key, job);
    env.storage().persistent().extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND_TO);
    env.storage().instance().extend_ttl(TTL_THRESHOLD, TTL_EXTEND_TO);
}

pub fn active(job: &Job) -> Result<(), Error> {
    if job.status == Status::Active { Ok(()) } else { Err(Error::NotActive) }
}

pub fn before_deadline(env: &Env, job: &Job) -> Result<(), Error> {
    if env.ledger().timestamp() < job.deadline { Ok(()) } else { Err(Error::DeadlinePassed) }
}
