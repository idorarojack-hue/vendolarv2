import { filterSyntheticSymbols, lastDigit, PUBLIC_WS_URL, TSymbol } from './feed';
import { findSignals } from './signals';

// AI Scanner engine: reads recent ticks of every synthetic index from the
// public feed, scores Over/Under trades on each, and builds the bot that
// trades the chosen one. Scores describe past ticks; they do not predict.

/** Pair 1 = Over 1 / Under 8, pair 2 = Over 2 / Under 7, pair 3 = Over 3 / Under 6 */
export type TPair = 1 | 2 | 3;
export type TMarketTicks = { symbol: string; name: string; pip_size: number; quotes: number[] };
export type TCandidate = {
    symbol: string;
    name: string;
    contract_type: 'DIGITOVER' | 'DIGITUNDER';
    barrier: number;
    /** Share of scanned ticks (0-100) on which this trade would have won */
    win_share: number;
    /** win_share minus the share expected from evenly spread digits */
    edge: number;
    /** One of the digit rules points the same way on this market */
    confirmed: boolean;
};
export type TBotSettings = {
    symbol: string;
    contract_type: 'DIGITOVER' | 'DIGITUNDER';
    barrier: number;
    stake: number;
    multiplier: number;
    take_profit: number;
    stop_loss: number;
    currency: string;
};

export const PAIRS: TPair[] = [1, 2, 3];

export const evaluateMarket = (market: TMarketTicks, pairs: TPair[]): TCandidate[] => {
    const digits = market.quotes.map(quote => lastDigit(quote, market.pip_size));
    if (!digits.length) return [];
    const signals = findSignals(market.quotes, market.pip_size).filter(signal => signal.trade_type === 'over_under');
    const share = (wins: (digit: number) => boolean) => (digits.filter(wins).length / digits.length) * 100;

    return pairs.flatMap(pair => {
        const expected = (9 - pair) * 10;
        const under_barrier = 9 - pair;
        const over_share = share(digit => digit > pair);
        const under_share = share(digit => digit < under_barrier);
        const base = { symbol: market.symbol, name: market.name };
        return [
            {
                ...base,
                contract_type: 'DIGITOVER' as const,
                barrier: pair,
                win_share: over_share,
                edge: over_share - expected,
                confirmed: signals.some(signal => signal.side_index === 0),
            },
            {
                ...base,
                contract_type: 'DIGITUNDER' as const,
                barrier: under_barrier,
                win_share: under_share,
                edge: under_share - expected,
                confirmed: signals.some(signal => signal.side_index === 1),
            },
        ];
    });
};

/** Best trade across all markets: rule-confirmed first, then the most lopsided. */
export const pickBest = (markets: TMarketTicks[], pairs: TPair[]): TCandidate | null => {
    const candidates = markets.flatMap(market => evaluateMarket(market, pairs));
    if (!candidates.length) return null;
    return candidates.sort((a, b) => Number(b.confirmed) - Number(a.confirmed) || b.edge - a.edge)[0];
};

export const tradeLabel = (candidate: Pick<TCandidate, 'contract_type' | 'barrier'>) =>
    `${candidate.contract_type === 'DIGITOVER' ? 'Over' : 'Under'} ${candidate.barrier}`;

/**
 * Fetches the latest ticks of every synthetic index, one market at a time so
 * progress can be reported. Resolves with whatever arrived before the timeout.
 */
export const scanAllMarkets = (
    tick_count: number,
    onProgress: (done: number, total: number) => void,
    timeout_ms = 45000
): Promise<TMarketTicks[]> =>
    new Promise(resolve => {
        const markets: TMarketTicks[] = [];
        const socket = new WebSocket(PUBLIC_WS_URL);
        let symbols: TSymbol[] = [];
        let index = 0;
        let is_done = false;

        const finish = () => {
            if (is_done) return;
            is_done = true;
            clearTimeout(timer);
            socket.close();
            resolve(markets);
        };
        const timer = setTimeout(finish, timeout_ms);
        const requestNext = () => {
            if (index >= symbols.length) {
                finish();
                return;
            }
            socket.send(
                JSON.stringify({
                    ticks_history: symbols[index].underlying_symbol,
                    count: tick_count,
                    end: 'latest',
                    style: 'ticks',
                    req_id: index + 1,
                })
            );
        };

        socket.onopen = () => socket.send(JSON.stringify({ active_symbols: 'brief' }));
        socket.onmessage = event => {
            const message = JSON.parse(event.data);
            if (message.msg_type === 'active_symbols') {
                if (message.error) {
                    finish();
                    return;
                }
                symbols = filterSyntheticSymbols(message.active_symbols);
                onProgress(0, symbols.length);
                requestNext();
                return;
            }
            if (message.req_id !== index + 1) return;
            const item = symbols[index];
            if (!message.error && message.history?.prices) {
                markets.push({
                    symbol: item.underlying_symbol,
                    name: item.underlying_symbol_name,
                    pip_size: message.pip_size ?? 2,
                    quotes: message.history.prices,
                });
            }
            index += 1;
            onProgress(index, symbols.length);
            requestNext();
        };
        socket.onerror = finish;
        socket.onclose = finish;
    });

const VARS = {
    initial: { id: 'vdAiModesInitialStake', name: 'Initial Stake' },
    multiplier: { id: 'vdAiModesMultiplier', name: 'Recovery Multiplier' },
    current: { id: 'vdAiModesCurrentStake', name: 'Current Stake' },
};

const number = (value: number) => `<block type="math_number"><field name="NUM">${value}</field></block>`;
const getVar = (variable: { id: string; name: string }) =>
    `<block type="variables_get"><field name="VAR" id="${variable.id}" variabletype="">${variable.name}</field></block>`;
const setVar = (variable: { id: string; name: string }, value: string, next = '') =>
    `<block type="variables_set"><field name="VAR" id="${variable.id}" variabletype="">${variable.name}</field><value name="VALUE">${value}</value>${next ? `<next>${next}</next>` : ''}</block>`;
const compareProfit = (op: 'LT' | 'GT', value: number) =>
    `<block type="logic_compare"><field name="OP">${op}</field><value name="A"><block type="total_profit"></block></value><value name="B">${number(value)}</value></block>`;

/**
 * A one-tick Over/Under bot: resets the stake after a win, multiplies it after
 * a loss, and stops once total profit reaches the take profit or stop loss.
 */
export const buildBotXml = (settings: TBotSettings) => {
    const { symbol, contract_type, barrier, stake, multiplier, take_profit, stop_loss, currency } = settings;
    const safe_symbol = symbol.replace(/[^A-Za-z0-9_]/g, '');
    const safe_currency = currency.replace(/[^A-Za-z0-9]/g, '');

    return `<xml xmlns="http://www.w3.org/1999/xhtml" collection="false" is_dbot="true">
<variables>${Object.values(VARS)
        .map(item => `<variable type="" id="${item.id}" islocal="false" iscloud="false">${item.name}</variable>`)
        .join('')}</variables>
<block type="trade_definition" x="0" y="0">
<statement name="TRADE_OPTIONS">
<block type="trade_definition_market" deletable="false" movable="false">
<field name="MARKET_LIST">synthetic_index</field><field name="SUBMARKET_LIST">random_index</field><field name="SYMBOL_LIST">${safe_symbol}</field>
<next><block type="trade_definition_tradetype" deletable="false" movable="false">
<field name="TRADETYPECAT_LIST">digits</field><field name="TRADETYPE_LIST">overunder</field>
<next><block type="trade_definition_contracttype" deletable="false" movable="false">
<field name="TYPE_LIST">${contract_type}</field>
<next><block type="trade_definition_candleinterval" deletable="false" movable="false">
<field name="CANDLEINTERVAL_LIST">60</field>
<next><block type="trade_definition_restartbuysell" deletable="false" movable="false">
<field name="TIME_MACHINE_ENABLED">FALSE</field>
<next><block type="trade_definition_restartonerror" deletable="false" movable="false">
<field name="RESTARTONERROR">TRUE</field>
</block></next></block></next></block></next></block></next></block></next></block>
</statement>
<statement name="INITIALIZATION">
${setVar(VARS.initial, number(stake), setVar(VARS.multiplier, number(multiplier), setVar(VARS.current, getVar(VARS.initial))))}
</statement>
<statement name="SUBMARKET">
<block type="trade_definition_tradeoptions">
<mutation has_first_barrier="false" has_second_barrier="false" has_prediction="true"></mutation>
<field name="DURATIONTYPE_LIST">t</field><field name="CURRENCY_LIST">${safe_currency}</field>
<value name="DURATION"><shadow type="math_number"><field name="NUM">1</field></shadow></value>
<value name="AMOUNT"><shadow type="math_number"><field name="NUM">${stake}</field></shadow>${getVar(VARS.current)}</value>
<value name="PREDICTION"><shadow type="math_number"><field name="NUM">${barrier}</field></shadow></value>
</block>
</statement>
</block>
<block type="before_purchase" x="0" y="560">
<statement name="BEFOREPURCHASE_STACK"><block type="purchase"><field name="PURCHASE_LIST">${contract_type}</field></block></statement>
</block>
<block type="after_purchase" x="700" y="0">
<statement name="AFTERPURCHASE_STACK">
<block type="controls_if"><mutation else="1"></mutation>
<value name="IF0"><block type="contract_check_result"><field name="CHECK_RESULT">win</field></block></value>
<statement name="DO0">${setVar(VARS.current, getVar(VARS.initial))}</statement>
<statement name="ELSE">${setVar(
        VARS.current,
        `<block type="math_arithmetic"><field name="OP">MULTIPLY</field><value name="A">${getVar(VARS.current)}</value><value name="B">${getVar(VARS.multiplier)}</value></block>`
    )}</statement>
<next><block type="controls_if">
<value name="IF0"><block type="logic_operation"><field name="OP">AND</field><value name="A">${compareProfit('LT', take_profit)}</value><value name="B">${compareProfit('GT', -Math.abs(stop_loss))}</value></block></value>
<statement name="DO0"><block type="trade_again"></block></statement>
</block></next>
</block>
</statement>
</block>
</xml>`;
};
