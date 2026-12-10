/**
 * The Pulse AI Scanner's five setups. Each looks at one market's last digits (oldest first) and may return
 * a trade. Pure logic (tested).
 *
 * Digit percentages are counted over the last STATS_WINDOW ticks. A digit is "losing strength" when its
 * percentage is lower now than it was TREND_LAG ticks ago (the same window, moved back).
 *
 * Reminder shown in the UI: on volatility indices each digit is random, so these setups decide *when* to
 * trade, not *whether you win*.
 */
import type { TDigitRule, TDigitTrade } from './digit-strategies';

export const STATS_WINDOW = 900;
export const TREND_LAG = 100;
/** Ticks of history a market needs before the percentage setups can be read. */
export const SCANNER_HISTORY = STATS_WINDOW + TREND_LAG;

export type TScannerRuleId = 'top-three' | 'even-strong' | 'low-fading' | 'high-fading' | 'odd-run';

export type TScannerSignal = { id: TScannerRuleId; trade: TDigitTrade };

export const SCANNER_RULES: Array<{ id: TScannerRuleId; name: string; description: string }> = [
    {
        id: 'top-three',
        name: 'Top three digits',
        description: 'The three digits with the highest percentages are all 6-9 → Over 4. All 0-3 → Under 5.',
    },
    {
        id: 'even-strong',
        name: 'Even strong',
        description: 'Every even digit is above 10.5% and at least three odd digits are below 10% → Even.',
    },
    {
        id: 'low-fading',
        name: 'Low digits fading',
        description: 'Digits 0, 1 and 2 are each 8% or lower and losing strength → Over 2.',
    },
    {
        id: 'high-fading',
        name: 'High digits fading',
        description: 'Digits 7, 8 and 9 are each 9% or lower and losing strength → Under 7.',
    },
    {
        id: 'odd-run',
        name: 'Three odd digits',
        description: 'The last three digits are all odd → Even.',
    },
];

export const ALL_SCANNER_RULES = SCANNER_RULES.map(rule => rule.id);

const EVEN = [0, 2, 4, 6, 8];
const ODD = [1, 3, 5, 7, 9];

const countsOf = (digits: number[]) => {
    const counts = new Array(10).fill(0);
    digits.forEach(digit => (counts[digit] += 1));
    return counts as number[];
};

const percentages = (digits: number[]) => countsOf(digits).map(count => (count / digits.length) * 100);

/** Digit percentages now and TREND_LAG ticks ago, or null while the market has too little history. */
export const scannerStats = (digits: number[]) => {
    if (digits.length < SCANNER_HISTORY) return null;
    return {
        now: percentages(digits.slice(-STATS_WINDOW)),
        before: percentages(digits.slice(-SCANNER_HISTORY, -TREND_LAG)),
    };
};

/**
 * Digits holding the three highest percentages. When digits tie for third place, all of them are included,
 * so a tie can never hide a digit from the range check.
 */
export const topThreeDigits = (shares: number[]) => {
    const third = [...shares].sort((a, b) => b - a)[2];
    return shares.flatMap((share, digit) => (share >= third ? [digit] : []));
};

const topThree = (now: number[]): TDigitTrade | null => {
    const top = topThreeDigits(now);
    if (top.every(digit => digit >= 6)) {
        return {
            contract_type: 'DIGITOVER',
            digit: 4,
            duration: 1,
            reason: `Top digits ${top.join(', ')} are all 6-9`,
        };
    }
    if (top.every(digit => digit <= 3)) {
        return {
            contract_type: 'DIGITUNDER',
            digit: 5,
            duration: 1,
            reason: `Top digits ${top.join(', ')} are all 0-3`,
        };
    }
    return null;
};

const evenStrong = (now: number[]): TDigitTrade | null => {
    const weak_odd = ODD.filter(digit => now[digit] < 10);
    if (!EVEN.every(digit => now[digit] > 10.5) || weak_odd.length < 3) return null;
    return {
        contract_type: 'DIGITEVEN',
        duration: 1,
        reason: `Even digits all above 10.5%, odd digits ${weak_odd.join(', ')} below 10%`,
    };
};

const fading = (now: number[], before: number[], group: number[], limit: number) =>
    group.every(digit => now[digit] <= limit && now[digit] < before[digit]);

/** Every setup that matches right now, in the order the scanner trades them. */
export const scannerSignals = (digits: number[], enabled: TScannerRuleId[] = ALL_SCANNER_RULES): TScannerSignal[] => {
    const stats = scannerStats(digits);
    const found: Array<[TScannerRuleId, TDigitTrade | null]> = [];
    if (stats) {
        const { now, before } = stats;
        found.push(['top-three', topThree(now)]);
        found.push(['even-strong', evenStrong(now)]);
        found.push([
            'low-fading',
            fading(now, before, [0, 1, 2], 8)
                ? {
                      contract_type: 'DIGITOVER',
                      digit: 2,
                      duration: 1,
                      reason: 'Digits 0, 1, 2 at 8% or lower and falling',
                  }
                : null,
        ]);
        found.push([
            'high-fading',
            fading(now, before, [7, 8, 9], 9)
                ? {
                      contract_type: 'DIGITUNDER',
                      digit: 7,
                      duration: 1,
                      reason: 'Digits 7, 8, 9 at 9% or lower and falling',
                  }
                : null,
        ]);
    }
    const last = digits.slice(-3);
    found.push([
        'odd-run',
        last.length === 3 && last.every(digit => digit % 2 !== 0)
            ? { contract_type: 'DIGITEVEN', duration: 1, reason: `Last three digits ${last.join(', ')} are odd` }
            : null,
    ]);
    return found.flatMap(([id, trade]) => (trade && enabled.includes(id) ? [{ id, trade }] : []));
};

/** Rule for the auto-trade engine: the first matching setup among the enabled ones. */
export const scannerRule =
    (enabled: TScannerRuleId[] = ALL_SCANNER_RULES): TDigitRule =>
    digits =>
        scannerSignals(digits, enabled)[0]?.trade ?? null;
