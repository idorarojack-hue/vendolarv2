import { WS_SERVERS } from '@/components/shared';

// Helpers for reading Deriv's public price feed (no login needed).

export type TSymbol = { underlying_symbol: string; underlying_symbol_name: string };

export const PUBLIC_WS_URL = WS_SERVERS.PRODUCTION.replace(/^http/, 'ws');

export const lastDigit = (quote: number, pip_size: number) => Number(quote.toFixed(pip_size).slice(-1));

export const filterSyntheticSymbols = (active_symbols: Array<TSymbol & { market: string; submarket: string }>) =>
    active_symbols
        .filter(item => item.market === 'synthetic_index' && item.submarket === 'random_index')
        .sort((a, b) => a.underlying_symbol_name.localeCompare(b.underlying_symbol_name));
