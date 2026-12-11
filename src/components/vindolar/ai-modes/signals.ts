import { lastDigit } from './feed';

// Signal scanner rules. Each rule looks at the last digits of recent ticks and,
// when its condition holds, names the trade to place. They describe what has
// already happened; they do not predict the next tick.

export type TSignalRule =
    | 'top_high'
    | 'top_low'
    | 'even_strong'
    | 'low_fading'
    | 'high_fading'
    | 'three_odd'
    | 'setup_over'
    | 'setup_under';
export type TSignal = {
    rule: TSignalRule;
    trade_type: 'even_odd' | 'over_under';
    /** 0 = Even / Over, 1 = Odd / Under */
    side_index: 0 | 1;
    /** Barrier for Over/Under trades; unused for Even/Odd */
    digit: number;
};

/** Percentage rules are meaningless on a handful of ticks */
export const MIN_SIGNAL_TICKS = 50;

const EVEN_DIGITS = [0, 2, 4, 6, 8];
const ODD_DIGITS = [1, 3, 5, 7, 9];

const digitShares = (digits: number[]) => {
    const counts = Array.from({ length: 10 }, () => 0);
    digits.forEach(digit => {
        counts[digit] += 1;
    });
    return counts.map(count => (digits.length ? (count / digits.length) * 100 : 0));
};

export const findSignals = (quotes: number[], pip_size: number): TSignal[] => {
    const digits = quotes.map(quote => lastDigit(quote, pip_size));
    const signals: TSignal[] = [];

    // Last three digits in a row are odd → Even
    if (digits.length >= 3 && digits.slice(-3).every(digit => digit % 2 === 1)) {
        signals.push({ rule: 'three_odd', trade_type: 'even_odd', side_index: 0, digit: 0 });
    }

    if (digits.length < MIN_SIGNAL_TICKS) return signals;

    const shares = digitShares(digits);
    const half = Math.floor(digits.length / 2);
    const older = digitShares(digits.slice(0, half));
    const newer = digitShares(digits.slice(half));
    // "Losing strength": the digit appears less often in the newer half of the window
    const isFading = (digit: number) => newer[digit] < older[digit];

    // The three most frequent digits (and anything tied with the third) all sit in one band
    const third_share = [...shares].sort((a, b) => b - a)[2];
    const top = shares.map((share, digit) => ({ share, digit })).filter(item => item.share >= third_share);
    const is_top_high = top.every(item => item.digit >= 6);
    const is_top_low = top.every(item => item.digit <= 3);
    if (is_top_high) {
        signals.push({ rule: 'top_high', trade_type: 'over_under', side_index: 0, digit: 5 });
    } else if (is_top_low) {
        signals.push({ rule: 'top_low', trade_type: 'over_under', side_index: 1, digit: 4 });
    }

    // Every even digit above 10.5% and at least three odd digits below 10% → Even
    if (
        EVEN_DIGITS.every(digit => shares[digit] > 10.5) &&
        ODD_DIGITS.filter(digit => shares[digit] < 10).length >= 3
    ) {
        signals.push({ rule: 'even_strong', trade_type: 'even_odd', side_index: 0, digit: 0 });
    }

    // Digits 0, 1 and 2 at or below 8% and fading → Over 2
    const is_low_fading = [0, 1, 2].every(digit => shares[digit] <= 8 && isFading(digit));
    if (is_low_fading) {
        signals.push({ rule: 'low_fading', trade_type: 'over_under', side_index: 0, digit: 2 });
    }

    // Digits 7, 8 and 9 at or below 9% and fading → Under 7
    const is_high_fading = [7, 8, 9].every(digit => shares[digit] <= 9 && isFading(digit));
    if (is_high_fading) {
        signals.push({ rule: 'high_fading', trade_type: 'over_under', side_index: 1, digit: 7 });
    }

    // The full Under setup: 7, 8 and 9 weak and fading AND the three most
    // frequent digits all in 0-3 → Under 7. The Over setup is its mirror.
    if (is_high_fading && is_top_low) {
        signals.push({ rule: 'setup_under', trade_type: 'over_under', side_index: 1, digit: 7 });
    }
    if (is_low_fading && is_top_high) {
        signals.push({ rule: 'setup_over', trade_type: 'over_under', side_index: 0, digit: 2 });
    }

    return signals;
};
