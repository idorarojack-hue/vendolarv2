import { useEffect, useState } from 'react';
import { TContractParams, toContractParameters } from '@/services/vindolar/contracts';
import { marketData } from '@/services/vindolar/market-data';
import { isLoggedInForTrading, subscribeAuthenticatedProposal } from '@/services/vindolar/trading';
import { useMarketDataStatus } from './useMarketData';

export type TProposalState = {
    is_loading: boolean;
    error?: string;
    payout?: number;
    ask_price?: number;
    /** Accumulators: highest possible payout and number of ticks. */
    max_payout?: number;
    max_ticks?: number;
    /** Accumulators: current range around the spot, and how many ticks recent contracts stayed in range. */
    high_barrier?: number;
    low_barrier?: number;
    barrier_spot_distance?: string;
    ticks_stayed_in?: number[];
    /** Turbos / vanillas: payout per point. */
    payout_per_point?: string;
    /** Multipliers: price level that closes the contract, and the deal-cancellation fee. */
    stop_out?: number;
    cancellation_fee?: number;
    /** Turbos: fresh barrier choices for this side (they move with the price). */
    barrier_choices?: string[];
    longcode?: string;
};

const toNumber = (value: unknown) =>
    value === undefined || value === null || value === '' ? undefined : Number(value);

/** Errors that come from a passing problem on Deriv's side (not from the contract settings). */
const TRANSIENT_CODES = new Set(['InternalServerError', 'RateLimit', 'ServiceUnavailable', 'WrongResponse']);
export const isTransientProposalError = (error: { code?: string; message?: string } | undefined) =>
    Boolean(error) &&
    (TRANSIENT_CODES.has(error?.code ?? '') ||
        /internal server error|server error|try again|timed? ?out|temporarily/i.test(error?.message ?? ''));

const RETRY_DELAYS_MS = [1500, 3000, 6000, 10000];
export const BUSY_MESSAGE = "Deriv's pricing is busy. Retrying…";

const toState = (proposal: any): TProposalState => ({
    is_loading: false,
    payout: Number(proposal.payout),
    ask_price: Number(proposal.ask_price),
    max_payout: proposal.contract_details?.maximum_payout,
    max_ticks: proposal.contract_details?.maximum_ticks,
    high_barrier: toNumber(proposal.contract_details?.high_barrier),
    low_barrier: toNumber(proposal.contract_details?.low_barrier),
    barrier_spot_distance: proposal.contract_details?.barrier_spot_distance,
    ticks_stayed_in: proposal.contract_details?.ticks_stayed_in,
    payout_per_point: proposal.display_number_of_contracts,
    stop_out: toNumber(proposal.limit_order?.stop_out?.order_amount),
    cancellation_fee: toNumber(proposal.cancellation?.ask_price),
    barrier_choices: proposal.barrier_choices,
    longcode: proposal.longcode,
});

/**
 * Live price quote (payout) for a contract, kept up to date while inputs stay the same.
 * When `is_logged_in`, quotes come from the logged-in connection so they match what a trade pays;
 * otherwise from the public connection (works before login). Pass `null` to pause.
 *
 * Deriv sometimes answers a quote with "internal server error" (seen on real accounts). The quote
 * then comes from the public connection instead (same contract, same payout), and a passing error on
 * that one is retried quietly, so the buy buttons don't stay stuck on an error.
 */
export const useProposal = (
    params: TContractParams | null,
    { is_logged_in = false, debounce_ms = 250 }: { is_logged_in?: boolean; debounce_ms?: number } = {}
): TProposalState => {
    const [state, setState] = useState<TProposalState>({ is_loading: true });
    const is_connected = useMarketDataStatus();
    const key = params ? JSON.stringify(params) : '';

    useEffect(() => {
        if (!params) return undefined;
        setState({ is_loading: true });
        let unsubscribe: () => void = () => undefined;
        let retry_timer: ReturnType<typeof setTimeout> | undefined;
        let is_active = true;
        let attempt = 0;
        const request = { proposal: 1, ...toContractParameters(params) };

        const start = (use_logged_in: boolean) => {
            if (!is_active) return;
            unsubscribe();
            const subscribe = use_logged_in ? subscribeAuthenticatedProposal : marketData.subscribe.bind(marketData);
            unsubscribe = subscribe(request, data => {
                if (!is_active) return;
                if (data.error) {
                    if (use_logged_in) {
                        // Same contract on the public connection; the buy itself is sent separately.
                        start(false);
                        return;
                    }
                    if (isTransientProposalError(data.error)) {
                        const delay = RETRY_DELAYS_MS[Math.min(attempt, RETRY_DELAYS_MS.length - 1)];
                        attempt += 1;
                        // Keep the buttons usable through the first quiet retries.
                        setState(prev =>
                            attempt > 2 || prev.payout === undefined
                                ? { ...prev, is_loading: false, error: BUSY_MESSAGE }
                                : prev
                        );
                        retry_timer = setTimeout(() => start(is_logged_in && isLoggedInForTrading()), delay);
                        return;
                    }
                    setState({ is_loading: false, error: data.error.message ?? 'This contract is not available.' });
                    return;
                }
                const proposal = data.proposal;
                if (!proposal) return;
                attempt = 0;
                setState(toState(proposal));
            });
        };

        const timer = setTimeout(() => start(is_logged_in && isLoggedInForTrading()), debounce_ms);

        return () => {
            is_active = false;
            clearTimeout(timer);
            if (retry_timer) clearTimeout(retry_timer);
            unsubscribe();
        };
        // `key` captures every field of `params`; `is_connected` re-subscribes after a reconnect.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [key, is_connected, is_logged_in, debounce_ms]);

    return state;
};
