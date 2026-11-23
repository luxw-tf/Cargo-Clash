use anchor_lang::prelude::*;

pub mod phase {
    pub const LOBBY: u8 = 0;
    pub const PLAYING: u8 = 1;
    pub const ENDED: u8 = 2;
}

pub mod crate_state {
    /// Waiting for a VRF roll (requested or not yet requested).
    pub const ROLLING: u8 = 0;
    pub const LOOSE: u8 = 1;
    pub const CARRIED: u8 = 2;
}

pub const NO_WINNER: u8 = 255;
pub const DRAW: u8 = 2;

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Default, InitSpace)]
pub struct Seat {
    /// The player's wallet (owner of the haul).
    pub wallet: Pubkey,
    /// Browser match key that signs every step for this seat.
    pub key: Pubkey,
    pub joined: bool,
    pub x: u16,
    pub y: u16,
    /// Last accepted step sequence number (replays and reorders are rejected).
    pub seq: u32,
    /// Slot of the last accepted step.
    pub last_slot: u64,
    pub score: u16,
    /// Banked items per rarity: Common, Rare, Epic, Legendary.
    pub haul: [u8; 4],
    /// Cannot pick up the crate before this slot.
    pub cooldown_until: u64,
    /// Set on base after the haul is claimed (claim_haul, later).
    pub claimed: bool,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Default, InitSpace)]
pub struct CrateBox {
    pub state: u8,
    pub x: u16,
    pub y: u16,
    pub rarity: u8,
    /// Seat index carrying it (valid when state == CARRIED).
    pub carrier: u8,
    /// Earliest slot a VRF roll may be requested.
    pub ready_slot: u64,
    /// Nonce of the live VRF request. A callback for any other nonce is rejected.
    pub nonce: u64,
    pub pending: bool,
    pub requested_slot: u64,
    /// How many crates have spawned this match.
    pub spawned: u16,
}

#[account]
#[derive(InitSpace)]
pub struct Match {
    pub host: Pubkey,
    pub match_id: u64,
    pub bump: u8,
    pub phase: u8,
    pub started_at: i64,
    pub deadline: i64,
    pub seats: [Seat; 2],
    /// The crate (named `cargo` because `crate` is a Rust keyword).
    pub cargo: CrateBox,
    pub winner: u8,
}

impl Match {
    pub fn seat_of_key(&self, key: &Pubkey) -> Option<usize> {
        (0..2).find(|&i| self.seats[i].joined && self.seats[i].key == *key)
    }
}
