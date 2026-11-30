import { marketData } from '@/services/vindolar/market-data';
import { isLoggedInForTrading, subscribeAuthenticatedProposal } from '@/services/vindolar/trading';
import { act, renderHook } from '@testing-library/react';
import { BUSY_MESSAGE, isTransientProposalError, useProposal } from '../useProposal';

jest.mock('@/services/vindolar/trading', () => ({
    isLoggedInForTrading: jest.fn(() => true),
    subscribeAuthenticatedProposal: jest.fn(),
}));
jest.mock('@/services/vindolar/market-data', () => ({
    marketData: { subscribe: jest.fn(), isConnected: true, onStatusChange: jest.fn(() => () => undefined) },
}));
jest.mock('../useMarketData', () => ({ useMarketDataStatus: () => true }));

const params = { contract_type: 'DIGITUNDER', symbol: '1HZ100V', amount: 1, currency: 'USD', duration: 1, digit: 8 };
const INTERNAL = { error: { code: 'InternalServerError', message: 'internal server error' } };
const quote = (payout: number) => ({ proposal: { payout, ask_price: 1 } });

const authSubscribe = subscribeAuthenticatedProposal as jest.Mock;
const publicSubscribe = marketData.subscribe as jest.Mock;

describe('useProposal', () => {
    beforeEach(() => {
        jest.useFakeTimers();
        authSubscribe.mockReset();
        publicSubscribe.mockReset();
        (isLoggedInForTrading as jest.Mock).mockReturnValue(true);
    });
    afterEach(() => jest.useRealTimers());

    it('shows the public quote when the logged-in quote fails with internal server error', () => {
        authSubscribe.mockImplementation((_req, onUpdate) => {
            onUpdate(INTERNAL);
            return () => undefined;
        });
        publicSubscribe.mockImplementation((_req, onUpdate) => {
            onUpdate(quote(1.23));
            return () => undefined;
        });

        const { result } = renderHook(() => useProposal(params, { is_logged_in: true }));
        act(() => {
            jest.advanceTimersByTime(300);
        });

        expect(result.current.error).toBeUndefined();
        expect(result.current.payout).toBe(1.23);
    });

    it('retries a passing error and recovers instead of staying stuck', () => {
        authSubscribe.mockImplementation((_req, onUpdate) => {
            onUpdate(INTERNAL);
            return () => undefined;
        });
        let calls = 0;
        publicSubscribe.mockImplementation((_req, onUpdate) => {
            calls += 1;
            onUpdate(calls === 1 ? INTERNAL : quote(1.5));
            return () => undefined;
        });

        const { result } = renderHook(() => useProposal(params, { is_logged_in: true }));
        act(() => {
            jest.advanceTimersByTime(300);
        });
        expect(result.current.error).toBe(BUSY_MESSAGE);

        act(() => {
            jest.advanceTimersByTime(1600);
        });
        expect(result.current.error).toBeUndefined();
        expect(result.current.payout).toBe(1.5);
    });

    it('shows a real contract error without retrying', () => {
        authSubscribe.mockImplementation((_req, onUpdate) => {
            onUpdate({ error: { code: 'ContractBuyValidationError', message: 'Barrier is not allowed.' } });
            return () => undefined;
        });
        publicSubscribe.mockImplementation((_req, onUpdate) => {
            onUpdate({ error: { code: 'ContractBuyValidationError', message: 'Barrier is not allowed.' } });
            return () => undefined;
        });

        const { result } = renderHook(() => useProposal(params, { is_logged_in: true }));
        act(() => {
            jest.advanceTimersByTime(20000);
        });
        expect(result.current.error).toBe('Barrier is not allowed.');
        expect(publicSubscribe).toHaveBeenCalledTimes(1);
    });

    it('recognises passing errors', () => {
        expect(isTransientProposalError({ code: 'InternalServerError' })).toBe(true);
        expect(isTransientProposalError({ message: 'internal server error' })).toBe(true);
        expect(isTransientProposalError({ code: 'ContractBuyValidationError', message: 'Barrier is not allowed.' })).toBe(
            false
        );
    });
});
