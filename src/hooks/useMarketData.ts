import { useEffect, useRef, useState } from 'react';
import { TTick } from '@/services/vindolar/digit-stats';
import { marketData, TMarketSymbol } from '@/services/vindolar/market-data';

const isPageHidden = () => typeof document !== 'undefined' && document.visibilityState === 'hidden';

/**
 * Live ticks for one market: the latest `count` ticks, oldest first.
 *
 * Screen updates pause while `paused` is set (e.g. a card scrolled off screen) and while the browser tab
 * is hidden; the ticks keep arriving and the latest ones are shown as soon as it is visible again. Only
 * the drawing pauses: bots and trades never depend on this hook.
 */
export const useTicks = (symbol: string | undefined, count: number, { paused = false }: { paused?: boolean } = {}) => {
    const [ticks, setTicks] = useState<TTick[]>([]);
    const latest = useRef<TTick[]>([]);
    const is_paused = useRef(paused);
    is_paused.current = paused;

    useEffect(() => {
        if (!symbol) return undefined;
        latest.current = [];
        setTicks([]);
        return marketData.subscribeTicks(
            symbol,
            all => {
                latest.current = all.length > count ? all.slice(-count) : all;
                if (!is_paused.current && !isPageHidden()) setTicks(latest.current);
            },
            { history: count }
        );
    }, [symbol, count]);

    // Catch up when the card comes back on screen or the tab is shown again.
    useEffect(() => {
        if (!paused && !isPageHidden()) setTicks(latest.current);
    }, [paused]);
    useEffect(() => {
        const onVisible = () => {
            if (!isPageHidden() && !is_paused.current) setTicks(latest.current);
        };
        document.addEventListener('visibilitychange', onVisible);
        return () => document.removeEventListener('visibilitychange', onVisible);
    }, []);

    return ticks;
};

/** Open volatility indices (loaded once and cached). */
export const useVolatilitySymbols = () => {
    const [symbols, setSymbols] = useState<TMarketSymbol[]>([]);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        let is_mounted = true;
        marketData
            .getVolatilitySymbols()
            .then(list => is_mounted && setSymbols(list))
            .catch(e => is_mounted && setError(e?.message ?? 'Could not load markets'));
        return () => {
            is_mounted = false;
        };
    }, []);

    return { symbols, error };
};

/** Whether the market data connection is open. */
export const useMarketDataStatus = () => {
    const [is_connected, setIsConnected] = useState(marketData.isConnected);
    useEffect(() => {
        const unsubscribe = marketData.onStatusChange(setIsConnected);
        return () => {
            unsubscribe();
        };
    }, []);
    return is_connected;
};
