#![no_std]
//! RELAY escrow: pays agents per passed milestone, lets a verifier replace an
//! agent that times out, and returns unpaid money after the deadline.
//!
//! Before `deadline` only approve/reassign work; from `deadline` on, only
//! refund does. The two can never both be valid.

mod store;
mod types;

#[cfg(test)]
mod tests;

use soroban_sdk::{contract, contractimpl, token::TokenClient, Address, BytesN, Env, Vec};
use store::{active, before_deadline, load, save};
pub use types::*;

const MAX_MILESTONES: u32 = 10;

#[contract]
pub struct Escrow;

#[contractimpl]
impl Escrow {
    /// Locks the whole budget and returns the job's id. Signed by the client.
    #[allow(clippy::too_many_arguments)]
    pub fn create_job(
        env: Env,
        client: Address,
        verifier: Address,
        token: Address,
        milestones: Vec<i128>,
        deadline: u64,
        timeout: u64,
        tests_hash: BytesN<32>,
    ) -> Result<u32, Error> {
        client.require_auth();
        if milestones.is_empty() || milestones.len() > MAX_MILESTONES {
            return Err(Error::BadMilestones);
        }
        let mut total: i128 = 0;
        for amount in milestones.iter() {
            if amount <= 0 {
                return Err(Error::BadAmount);
            }
            total = total.checked_add(amount).ok_or(Error::BadAmount)?;
        }
        let now = env.ledger().timestamp();
        if deadline <= now {
            return Err(Error::BadDeadline);
        }
        if timeout == 0 {
            return Err(Error::BadTimeout);
        }

        let id: u32 = env.storage().instance().get(&Key::NextId).unwrap_or(1);
        env.storage().instance().set(&Key::NextId, &(id + 1));
        let job = Job {
            client: client.clone(),
            verifier,
            token: token.clone(),
            milestones,
            next_milestone: 0,
            paid: 0,
            total,
            agent: None,
            deadline,
            timeout,
            last_progress: now,
            tests_hash,
            handover_hash: None,
            status: Status::Funded,
        };
        save(&env, id, &job);
        TokenClient::new(&env, &token).transfer(&client, &env.current_contract_address(), &total);
        JobCreated { job_id: id, client, total }.publish(&env);
        Ok(id)
    }

    /// Sets the first agent and starts its clock. Signed by the verifier.
    pub fn assign(env: Env, job_id: u32, agent: Address) -> Result<(), Error> {
        let mut job = load(&env, job_id)?;
        job.verifier.require_auth();
        if job.status != Status::Funded {
            return Err(Error::AlreadyAssigned);
        }
        before_deadline(&env, &job)?;
        job.agent = Some(agent.clone());
        job.status = Status::Active;
        job.last_progress = env.ledger().timestamp();
        save(&env, job_id, &job);
        AgentAssigned { job_id, agent }.publish(&env);
        Ok(())
    }

    /// Pays `agent` for `milestone`. Signed by the verifier.
    ///
    /// Both are named explicitly so that a late approval for a replaced agent,
    /// or a repeated call, is rejected instead of paying the wrong thing.
    pub fn approve_milestone(
        env: Env,
        job_id: u32,
        milestone: u32,
        agent: Address,
    ) -> Result<(), Error> {
        let mut job = load(&env, job_id)?;
        job.verifier.require_auth();
        active(&job)?;
        before_deadline(&env, &job)?;
        if job.agent != Some(agent.clone()) {
            return Err(Error::WrongAgent);
        }
        if milestone != job.next_milestone {
            return Err(Error::WrongMilestone);
        }
        let amount = job.milestones.get(milestone).ok_or(Error::WrongMilestone)?;
        job.next_milestone += 1;
        job.paid += amount;
        job.last_progress = env.ledger().timestamp();
        if job.next_milestone == job.milestones.len() {
            job.status = Status::Complete;
        }
        save(&env, job_id, &job);
        TokenClient::new(&env, &job.token).transfer(
            &env.current_contract_address(),
            &agent,
            &amount,
        );
        MilestonePaid { job_id, milestone, agent, amount }.publish(&env);
        Ok(())
    }

    /// Replaces an agent whose time ran out. Signed by the verifier.
    pub fn reassign(
        env: Env,
        job_id: u32,
        new_agent: Address,
        handover_hash: BytesN<32>,
    ) -> Result<(), Error> {
        let mut job = load(&env, job_id)?;
        job.verifier.require_auth();
        active(&job)?;
        before_deadline(&env, &job)?;
        let old_agent = job.agent.clone().ok_or(Error::NotActive)?;
        if old_agent == new_agent {
            return Err(Error::SameAgent);
        }
        let now = env.ledger().timestamp();
        if now < job.last_progress.saturating_add(job.timeout) {
            return Err(Error::NotTimedOut);
        }
        job.agent = Some(new_agent.clone());
        job.handover_hash = Some(handover_hash.clone());
        job.last_progress = now;
        save(&env, job_id, &job);
        AgentReplaced { job_id, old_agent, new_agent, handover_hash }.publish(&env);
        Ok(())
    }

    /// Returns the unpaid money once the deadline is reached. Signed by the client.
    pub fn refund(env: Env, job_id: u32) -> Result<i128, Error> {
        let mut job = load(&env, job_id)?;
        job.client.require_auth();
        if job.status != Status::Funded && job.status != Status::Active {
            return Err(Error::NotActive);
        }
        if env.ledger().timestamp() < job.deadline {
            return Err(Error::DeadlineNotReached);
        }
        let amount = job.total - job.paid;
        job.status = Status::Refunded;
        save(&env, job_id, &job);
        TokenClient::new(&env, &job.token).transfer(
            &env.current_contract_address(),
            &job.client,
            &amount,
        );
        JobRefunded { job_id, amount }.publish(&env);
        Ok(amount)
    }

    pub fn get_job(env: Env, job_id: u32) -> Result<Job, Error> {
        load(&env, job_id)
    }
}
