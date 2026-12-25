use super::setup::*;
use crate::{Error, Status};
use soroban_sdk::Vec;

#[test]
fn funding_locks_the_budget() {
    let w = World::new();
    let id = w.job();
    assert_eq!((w.held(), w.token.balance(&w.client)), (20, 80));
    let job = w.escrow.get_job(&id);
    assert_eq!((job.status, job.total, job.agent), (Status::Funded, 20, None));
    assert_eq!(job.tests_hash, w.hash(1));
}

#[test]
fn one_agent_can_finish_everything() {
    let w = World::new();
    let id = w.active_job();
    for m in 0..3 {
        w.escrow.approve_milestone(&id, &m, &w.a);
    }
    assert_eq!((w.token.balance(&w.a), w.held()), (20, 0));
    assert_eq!(w.escrow.get_job(&id).status, Status::Complete);
    assert_eq!(w.escrow.try_approve_milestone(&id, &3, &w.a), Err(Ok(Error::NotActive)));
}

#[test]
fn milestones_are_paid_in_order_and_once() {
    let w = World::new();
    let id = w.active_job();
    assert_eq!(w.escrow.try_approve_milestone(&id, &1, &w.a), Err(Ok(Error::WrongMilestone)));
    w.escrow.approve_milestone(&id, &0, &w.a);
    assert_eq!(w.escrow.try_approve_milestone(&id, &0, &w.a), Err(Ok(Error::WrongMilestone)));
    assert_eq!(w.token.balance(&w.a), 4);
}

#[test]
fn nothing_is_paid_before_an_agent_is_assigned() {
    let w = World::new();
    let id = w.job();
    assert_eq!(w.escrow.try_approve_milestone(&id, &0, &w.a), Err(Ok(Error::NotActive)));
}

#[test]
fn an_agent_is_assigned_only_once() {
    let w = World::new();
    let id = w.active_job();
    assert_eq!(w.escrow.try_assign(&id, &w.b), Err(Ok(Error::AlreadyAssigned)));
}

#[test]
fn jobs_do_not_share_money() {
    let w = World::new();
    let (one, two) = (w.active_job(), w.active_job());
    for m in 0..3 {
        w.escrow.approve_milestone(&one, &m, &w.a);
    }
    assert_eq!(w.held(), 20);
    w.at(DEADLINE);
    assert_eq!(w.escrow.refund(&two), 20);
    assert_eq!(w.held(), 0);
}

#[test]
fn bad_jobs_are_refused() {
    let w = World::new();
    let make = |amounts: &[i128], deadline: u64, timeout: u64| {
        w.escrow.try_create_job(
            &w.client,
            &w.verifier,
            &w.token.address,
            &Vec::from_slice(&w.env, amounts),
            &deadline,
            &timeout,
            &w.hash(1),
        )
    };
    assert_eq!(make(&[], DEADLINE, 30), Err(Ok(Error::BadMilestones)));
    assert_eq!(make(&[1; 11], DEADLINE, 30), Err(Ok(Error::BadMilestones)));
    assert_eq!(make(&[4, 0], DEADLINE, 30), Err(Ok(Error::BadAmount)));
    assert_eq!(make(&[4, -1], DEADLINE, 30), Err(Ok(Error::BadAmount)));
    assert_eq!(make(&[i128::MAX, 1], DEADLINE, 30), Err(Ok(Error::BadAmount)));
    assert_eq!(make(&[4], START, 30), Err(Ok(Error::BadDeadline)));
    assert_eq!(make(&[4], DEADLINE, 0), Err(Ok(Error::BadTimeout)));
    assert!(make(&[1; 10], DEADLINE, 30).is_ok());
    // More than the client owns: the token refuses and no job is stored.
    assert!(make(&[1_000], DEADLINE, 30).is_err());
    assert_eq!(w.escrow.try_get_job(&2), Err(Ok(Error::JobNotFound)));
}
