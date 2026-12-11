import { filterSyntheticSymbols, lastDigit, PUBLIC_WS_URL, TSymbol } from './feed';
import { findSignals } from './signals';

// AI Scanner engine: reads recent ticks of every 1-second volatility index
// (1HZ…V, the only markets it trades) from the public feed, scores Over/Under trades on each, and builds the bot that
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
    /** The full Over 2 / Under 7 setup holds on this market and this is that trade */
    is_setup: boolean;
};
export type TBotSettings = {
    symbol: string;
    contract_type: 'DIGITOVER' | 'DIGITUNDER';
    barrier: number;
    stake: number;
    /** Next stake after a loss = everything lost since the last win × this */
    recovery_factor: number;
    take_profit: number;
    stop_loss: number;
    currency: string;
};

export const PAIRS: TPair[] = [1, 2, 3];
export const MIN_RECOVERY = 80;
export const MAX_RECOVERY = 150;

/** Volatility 10 (1s) … Volatility 100 (1s) */
export const isOneSecondIndex = (symbol: string) => /^1HZ\d+V$/.test(symbol);

/** Payout / stake to assume when Deriv cannot be asked for a price (about 3% under fair odds). */
export const nominalRatio = (candidate: Pick<TCandidate, 'contract_type' | 'barrier'>) => {
    const winning_digits = candidate.contract_type === 'DIGITOVER' ? 9 - candidate.barrier : candidate.barrier;
    return 9.7 / winning_digits;
};

/**
 * Stake multiple that makes one win take back `recovery_percent` of the losses
 * it is applied to, on a contract paying `ratio` × stake.
 */
export const recoveryFactor = (recovery_percent: number, ratio: number) => recovery_percent / 100 / (ratio - 1);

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
                is_setup: pair === 2 && signals.some(signal => signal.rule === 'setup_over'),
            },
            {
                ...base,
                contract_type: 'DIGITUNDER' as const,
                barrier: under_barrier,
                win_share: under_share,
                edge: under_share - expected,
                confirmed: signals.some(signal => signal.side_index === 1),
                is_setup: pair === 2 && signals.some(signal => signal.rule === 'setup_under'),
            },
        ];
    });
};

/** Best trade across all markets: the full setup first, then rule-confirmed, then the most lopsided. */
export const pickBest = (markets: TMarketTicks[], pairs: TPair[]): TCandidate | null => {
    const candidates = markets.flatMap(market => evaluateMarket(market, pairs));
    if (!candidates.length) return null;
    return candidates.sort(
        (a, b) =>
            Number(b.is_setup) - Number(a.is_setup) || Number(b.confirmed) - Number(a.confirmed) || b.edge - a.edge
    )[0];
};

export const tradeLabel = (candidate: Pick<TCandidate, 'contract_type' | 'barrier'>) =>
    `${candidate.contract_type === 'DIGITOVER' ? 'Over' : 'Under'} ${candidate.barrier}`;

/**
 * Fetches the latest ticks of every 1-second index, one market at a time so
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
                symbols = filterSyntheticSymbols(message.active_symbols).filter(item =>
                    isOneSecondIndex(item.underlying_symbol)
                );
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
    factor: { id: 'vdAiModesRecoveryFactor', name: 'Recovery Factor' },
    loss: { id: 'vdAiModesLoss', name: 'Loss To Recover' },
    current: { id: 'vdAiModesCurrentStake', name: 'Current Stake' },
};
type TVar = { id: string; name: string };

const number = (value: number) => `<block type="math_number"><field name="NUM">${value}</field></block>`;
const getVar = (variable: TVar) =>
    `<block type="variables_get"><field name="VAR" id="${variable.id}" variabletype="">${variable.name}</field></block>`;
const chain = (next: string) => (next ? `<next>${next}</next>` : '');
const setVar = (variable: TVar, value: string, next = '') =>
    `<block type="variables_set"><field name="VAR" id="${variable.id}" variabletype="">${variable.name}</field><value name="VALUE">${value}</value>${chain(next)}</block>`;
const arith = (op: 'ADD' | 'MULTIPLY' | 'DIVIDE', a: string, b: string) =>
    `<block type="math_arithmetic"><field name="OP">${op}</field><value name="A">${a}</value><value name="B">${b}</value></block>`;
const compare = (op: 'LT' | 'GT', a: string, b: string) =>
    `<block type="logic_compare"><field name="OP">${op}</field><value name="A">${a}</value><value name="B">${b}</value></block>`;
const ifThen = (condition: string, then: string, next = '') =>
    `<block type="controls_if"><value name="IF0">${condition}</value><statement name="DO0">${then}</statement>${chain(next)}</block>`;
const TOTAL_PROFIT = '<block type="total_profit"></block>';
const cents = (value: string) =>
    arith(
        'DIVIDE',
        `<block type="math_round"><field name="OP">ROUND</field><value name="NUM">${arith('MULTIPLY', value, number(100))}</value></block>`,
        number(100)
    );

/**
 * A one-tick Over/Under bot. A win resets the stake. After a loss the next
 * stake is everything lost since the last win × the recovery factor, held to
 * what is left before the stop loss (never under the base stake). It stops
 * once total profit reaches the take profit or the stop loss.
 */
export const buildBotXml = (settings: TBotSettings) => {
    const { symbol, contract_type, barrier, stake, recovery_factor, take_profit, stop_loss, currency } = settings;
    const safe_symbol = symbol.replace(/[^A-Za-z0-9_]/g, '');
    const safe_currency = currency.replace(/[^A-Za-z0-9]/g, '');
    const loss_limit = Math.abs(stop_loss);
    const room = arith('ADD', number(loss_limit), TOTAL_PROFIT);

    const after_win = setVar(VARS.loss, number(0), setVar(VARS.current, getVar(VARS.initial)));
    const after_loss = setVar(
        VARS.loss,
        arith('ADD', getVar(VARS.loss), getVar(VARS.current)),
        setVar(
            VARS.current,
            arith('MULTIPLY', getVar(VARS.loss), getVar(VARS.factor)),
            ifThen(
                compare('GT', getVar(VARS.current), room),
                setVar(VARS.current, room),
                ifThen(
                    compare('LT', getVar(VARS.current), getVar(VARS.initial)),
                    setVar(VARS.current, getVar(VARS.initial)),
                    setVar(VARS.current, cents(getVar(VARS.current)))
                )
            )
        )
    );
    const initialization = setVar(
        VARS.initial,
        number(stake),
        setVar(
            VARS.factor,
            number(recovery_factor),
            setVar(VARS.loss, number(0), setVar(VARS.current, getVar(VARS.initial)))
        )
    );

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
${initialization}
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
<statement name="DO0">${after_win}</statement>
<statement name="ELSE">${after_loss}</statement>
<next><block type="controls_if">
<value name="IF0"><block type="logic_operation"><field name="OP">AND</field><value name="A">${compare('LT', TOTAL_PROFIT, number(take_profit))}</value><value name="B">${compare('GT', TOTAL_PROFIT, number(-loss_limit))}</value></block></value>
<statement name="DO0"><block type="trade_again"></block></statement>
</block></next>
</block>
</statement>
</block>
</xml>`;
};
