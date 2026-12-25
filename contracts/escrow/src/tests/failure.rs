use super::setup::*;
use crate::{Error, Status};
use soroban_sdk::{testutils::Address as _, Address, IntoVal};

#[test]
fn a_replacement_finishes_the_job() {
    let w = World::new();
    let id = w.active_job();
    w.escrow.approve_milestone(&id, &0, &w.a);
    w.at(START + TIMEOUT);
    w.escrow.reassign(&id, &w.b, &w.hash(2));
    assert_eq!(w.escrow.get_job(&id).handover_hash, Some(w.hash(2)));

    // A late approval for the replaced agent is rejected.
    assert_eq!(w.escrow.try_approve_milestone(&id, &1, &w.a), Err(Ok(Error::WrongAgent)));

    w.escrow.approve_milestone(&id, &1, &w.b);
    w.escrow.approve_milestone(&id, &2, &w.b);
    assert_eq!((w.token.balance(&w.a), w.token.balance(&w.b), w.held()), (4, 16, 0));
    assert_eq!(w.escrow.get_job(&id).status, Status::Complete);
}

#[test]
fn an_agent_keeps_the_job_until_its_time_is_up() {
    let w = World::new();
    let id = w.active_job();
    w.at(START + 20);
    w.escrow.approve_milestone(&id, &0, &w.a); // restarts the clock
    w.at(START + 20 + TIMEOUT - 1);
    assert_eq!(w.escrow.try_reassign(&id, &w.b, &w.hash(2)), Err(Ok(Error::NotTimedOut)));
    w.at(START + 20 + TIMEOUT);
    w.escrow.reassign(&id, &w.b, &w.hash(2));
    // B gets a full turn of its own.
    assert_eq!(w.escrow.try_reassign(&id, &w.a, &w.hash(3)), Err(Ok(Error::NotTimedOut)));
}

#[test]
fn an_agent_cannot_replace_itself() {
    let w = World::new();
    let id = w.active_job();
    w.at(START + TIMEOUT);
    assert_eq!(w.escrow.try_reassign(&id, &w.a, &w.hash(2)), Err(Ok(Error::SameAgent)));
}

#[test]
fn refund_returns_only_unpaid_money_and_only_once() {
    let w = World::new();
    let id = w.active_job();
    w.escrow.approve_milestone(&id, &0, &w.a);
    w.at(DEADLINE - 1);
    assert_eq!(w.escrow.try_refund(&id), Err(Ok(Error::DeadlineNotReached)));
    w.at(DEADLINE);
    assert_eq!(w.escrow.refund(&id), 16);
    assert_eq!((w.token.balance(&w.client), w.token.balance(&w.a), w.held()), (96, 4, 0));
    assert_eq!(w.escrow.try_refund(&id), Err(Ok(Error::NotActive)));
}

#[test]
fn a_job_nobody_started_can_be_refunded() {
    let w = World::new();
    let id = w.job();
    w.at(DEADLINE);
    assert_eq!(w.escrow.try_assign(&id, &w.a), Err(Ok(Error::DeadlinePassed)));
    assert_eq!(w.escrow.refund(&id), 20);
}

#[test]
fn nothing_but_refund_works_from_the_deadline_on() {
    let w = World::new();
    let id = w.active_job();
    w.at(DEADLINE);
    assert_eq!(w.escrow.try_approve_milestone(&id, &0, &w.a), Err(Ok(Error::DeadlinePassed)));
    assert_eq!(w.escrow.try_reassign(&id, &w.b, &w.hash(2)), Err(Ok(Error::DeadlinePassed)));
}

#[test]
fn a_finished_job_cannot_be_refunded() {
    let w = World::new();
    let id = w.active_job();
    for m in 0..3 {
        w.escrow.approve_milestone(&id, &m, &w.a);
    }
    w.at(DEADLINE);
    assert_eq!(w.escrow.try_refund(&id), Err(Ok(Error::NotActive)));
}

/// Replaces the blanket mock with one signature from `signer` for `call`.
fn signed_by<T: IntoVal<soroban_sdk::Env, soroban_sdk::Vec<soroban_sdk::Val>>>(
    w: &World,
    signer: &Address,
    call: &str,
    args: T,
) {
    use soroban_sdk::testutils::{MockAuth, MockAuthInvoke};
    w.env.mock_auths(&[MockAuth {
        address: signer,
        invoke: &MockAuthInvoke {
            contract: &w.escrow.address,
            fn_name: call,
            args: args.into_val(&w.env),
            sub_invokes: &[],
        },
    }]);
}

#[test]
fn only_the_right_party_can_sign() {
    let w = World::new();
    let id = w.active_job();
    let stranger = Address::generate(&w.env);
    for signer in [&w.a, &w.client, &stranger] {
        signed_by(&w, signer, "approve_milestone", (id, 0u32, w.a.clone()));
        assert!(w.escrow.try_approve_milestone(&id, &0, &w.a).is_err());
    }
    w.at(START + TIMEOUT);
    for signer in [&w.b, &w.client] {
        signed_by(&w, signer, "reassign", (id, w.b.clone(), w.hash(2)));
        assert!(w.escrow.try_reassign(&id, &w.b, &w.hash(2)).is_err());
    }
    signed_by(&w, &w.verifier, "approve_milestone", (id, 0u32, w.a.clone()));
    w.escrow.approve_milestone(&id, &0, &w.a);

    w.at(DEADLINE);
    signed_by(&w, &w.verifier, "refund", (id,));
    assert!(w.escrow.try_refund(&id).is_err());
    signed_by(&w, &w.client, "refund", (id,));
    assert_eq!(w.escrow.refund(&id), 16);
}
