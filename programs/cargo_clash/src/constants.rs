// Must match app/src/game/constants.ts. Change both together.

pub const MATCH_SEED: &[u8] = b"match";

pub const ARENA_W: i32 = 1280;
pub const ARENA_H: i32 = 720;
pub const KART_RADIUS: i32 = 18;

/// World units per second.
pub const MAX_SPEED: i32 = 300;
/// Carrier top speed is 75% of MAX_SPEED.
pub const CARRIER_SPEED_PCT: i32 = 75;

pub const PICKUP_RADIUS: i32 = 34;
pub const RAM_RADIUS: i32 = 40;
pub const RAM_MIN_STEP: i32 = 2;

pub const ROUND_SECONDS: i64 = 75;

/// Assumed ER slot length. Verified on devnet before tuning (see README "Measuring").
pub const SLOT_MS: i32 = 50;
/// A step may cover at most this many slots of movement (stops long jumps after a pause).
pub const MAX_SLOTS_PER_STEP: u64 = 10;
/// Extra allowance on the distance bound, in percent, for timing jitter.
pub const MOVE_TOLERANCE_PCT: i32 = 30;

/// Former carrier cannot re-pick for this many slots (~1.0 s).
pub const PICKUP_COOLDOWN_SLOTS: u64 = 20;
/// After a bank, the next crate can be requested after this many slots (~1.2 s).
pub const RESPAWN_DELAY_SLOTS: u64 = 24;
/// If a VRF callback has not arrived after this many slots (~6 s), a new request may supersede it.
pub const VRF_RETRY_SLOTS: u64 = 120;

pub const CRATE_SPAWN_X: u16 = 640;
pub const CRATE_SPAWN_Y: u16 = 360;
pub const SPAWNS: [(u16, u16); 2] = [(140, 360), (1140, 360)];

/// Bank gate rectangle (x, y, w, h).
pub const BANK: (i32, i32, i32, i32) = (640 - 90, 720 - 70, 180, 70);

/// Rarity weights out of 100 and points: Common, Rare, Epic, Legendary.
pub const RARITY_WEIGHTS: [u8; 4] = [60, 25, 12, 3];
pub const RARITY_POINTS: [u16; 4] = [1, 2, 3, 5];

pub fn rarity_from_roll(roll: u8) -> u8 {
    let mut acc: u16 = 0;
    for (i, w) in RARITY_WEIGHTS.iter().enumerate() {
        acc += *w as u16;
        if (roll as u16) < acc {
            return i as u8;
        }
    }
    0
}
