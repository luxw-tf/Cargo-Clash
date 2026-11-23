// Wallet connect through the Wallet Standard (Phantom, Solflare, Backpack and others), no adapter library.
// The site only reads the player's address for now; the onchain Cup and Belt will sign with the same wallet.
// Duelyard runs on Solana devnet.

import { getWallets } from "@wallet-standard/app";
import type { Wallet, WalletAccount } from "@wallet-standard/base";

type ConnectFeature = { "standard:connect": { connect(input?: { silent?: boolean }): Promise<{ accounts: readonly WalletAccount[] }> } };
type DisconnectFeature = { "standard:disconnect": { disconnect(): Promise<void> } };
type EventsFeature = { "standard:events": { on(event: "change", cb: (p: { accounts?: readonly WalletAccount[] }) => void): () => void } };

export const CLUSTER = "devnet";
const KEY = "duelyard.wallet.v1";

const isSolana = (w: Wallet) => w.chains.some((c) => c.startsWith("solana:")) && "standard:connect" in w.features;

let wallet: Wallet | null = null;
let account: WalletAccount | null = null;
const subs = new Set<(a: WalletAccount | null, w: Wallet | null) => void>();
const emit = () => subs.forEach((f) => f(account, wallet));

/** Solana wallets installed in this browser, in the order they registered. */
export function solanaWallets(): Wallet[] { return getWallets().get().filter(isSolana); }

/** Called with the connected account (or null) now and whenever it changes. */
export function onWallet(cb: (a: WalletAccount | null, w: Wallet | null) => void): () => void {
  subs.add(cb); cb(account, wallet);
  return () => subs.delete(cb);
}

export async function connect(w: Wallet, silent = false): Promise<WalletAccount | null> {
  const { accounts } = await (w.features as unknown as ConnectFeature)["standard:connect"].connect(silent ? { silent: true } : undefined);
  wallet = w; account = accounts[0] ?? null;
  (w.features as unknown as Partial<EventsFeature>)["standard:events"]?.on("change", ({ accounts: a }) => {
    if (a) { account = a[0] ?? null; emit(); }
  });
  try { if (account) localStorage.setItem(KEY, w.name); } catch { /* private mode */ }
  emit();
  return account;
}

export async function disconnect(): Promise<void> {
  const w = wallet;
  wallet = null; account = null;
  try { localStorage.removeItem(KEY); } catch { /* private mode */ }
  emit();
  await (w?.features as unknown as Partial<DisconnectFeature> | undefined)?.["standard:disconnect"]?.disconnect().catch(() => {});
}

/** Reconnects without a prompt if this browser connected before and the wallet allows it. */
export function restore(): void {
  let name: string | null = null;
  try { name = localStorage.getItem(KEY); } catch { /* private mode */ }
  if (!name) return;
  const tryIt = () => {
    const w = solanaWallets().find((x) => x.name === name);
    if (w) connect(w, true).catch(() => {});
    return !!w;
  };
  if (!tryIt()) { const off = getWallets().on("register", () => { if (tryIt()) off(); }); }
}

/** "7xKq…p3Fa": the short form of an address for labels. */
export const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;
