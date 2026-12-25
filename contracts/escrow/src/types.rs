use soroban_sdk::{contracterror, contractevent, contracttype, Address, BytesN, Vec};

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Error {
    JobNotFound = 1,
    BadMilestones = 2,
    BadAmount = 3,
    BadDeadline = 4,
    BadTimeout = 5,
    AlreadyAssigned = 6,
    NotActive = 7,
    WrongMilestone = 8,
    WrongAgent = 9,
    NotTimedOut = 10,
    DeadlinePassed = 11,
    DeadlineNotReached = 12,
    SameAgent = 13,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum Status {
    /// Money is locked, no agent yet.
    Funded,
    /// An agent is working.
    Active,
    /// Every milestone is paid.
    Complete,
    /// The unpaid money went back to the client.
    Refunded,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Job {
    pub client: Address,
    pub verifier: Address,
    pub token: Address,
    /// Payment for each milestone, in the token's smallest unit.
    pub milestones: Vec<i128>,
    /// Index of the next unpaid milestone, counted from 0.
    pub next_milestone: u32,
    pub paid: i128,
    pub total: i128,
    pub agent: Option<Address>,
    /// Ledger time from which work stops and a refund is allowed.
    pub deadline: u64,
    /// Seconds an agent has for each milestone before it can be replaced.
    pub timeout: u64,
    /// When the current agent's clock last restarted.
    pub last_progress: u64,
    /// SHA-256 of the requirements and tests, fixed when the job is funded.
    pub tests_hash: BytesN<32>,
    /// SHA-256 of the latest handover package.
    pub handover_hash: Option<BytesN<32>>,
    pub status: Status,
}

#[contracttype]
pub enum Key {
    NextId,
    Job(u32),
}

#[contractevent]
pub struct JobCreated {
    #[topic]
    pub job_id: u32,
    pub client: Address,
    pub total: i128,
}

#[contractevent]
pub struct AgentAssigned {
    #[topic]
    pub job_id: u32,
    pub agent: Address,
}

#[contractevent]
pub struct MilestonePaid {
    #[topic]
    pub job_id: u32,
    pub milestone: u32,
    pub agent: Address,
    pub amount: i128,
}

#[contractevent]
pub struct AgentReplaced {
    #[topic]
    pub job_id: u32,
    pub old_agent: Address,
    pub new_agent: Address,
    pub handover_hash: BytesN<32>,
}

#[contractevent]
pub struct JobRefunded {
    #[topic]
    pub job_id: u32,
    pub amount: i128,
}
