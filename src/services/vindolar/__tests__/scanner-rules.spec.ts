import {
    SCANNER_HISTORY,
    scannerRule,
    scannerSignals,
    STATS_WINDOW,
    topThreeDigits,
    TREND_LAG,
} from '../scanner-rules';

/** `counts[d]` copies of each digit, spread evenly so every part of the window has the same mix. */
const spread = (counts: number[]) => {
    const total = counts.reduce((a, b) => a + b, 0);
    const left = [...counts];
    const out: number[] = [];
    for (let i = 0; i < total; i++) {
        // Pick the digit that is furthest behind its share.
        let best = 0;
        let best_gap = -Infinity;
        left.forEach((remaining, digit) => {
            const gap = remaining / counts[digit] || 0;
            if (remaining > 0 && gap > best_gap) {
                best = digit;
                best_gap = gap;
            }
        });
        left[best] -= 1;
        out.push(best);
    }
    return out;
};

/** A full history: `older` fills the first TREND_LAG ticks, `counts` (summing to STATS_WINDOW) the rest. */
const history = (counts: number[], older: number[] = Array(TREND_LAG).fill(4), tail: number[] = [4, 4, 4]) => {
    const window = spread(counts);
    expect(window).toHaveLength(STATS_WINDOW);
    // The last three digits are fixed so the odd-run setup stays quiet unless a test wants it.
    const body = window.slice();
    tail.forEach(digit => {
        const at = body.lastIndexOf(digit);
        body.splice(at, 1);
    });
    return [...older, ...body, ...tail];
};

const ids = (digits: number[]) => scannerSignals(digits).map(signal => signal.id);
const FLAT = Array(10).fill(90);

describe('scanner rules', () => {
    it('stay quiet on an even market', () => {
        const digits = history(FLAT);
        expect(digits).toHaveLength(SCANNER_HISTORY);
        expect(ids(digits)).toEqual([]);
        expect(scannerRule()(digits)).toBeNull();
    });

    it('top three digits all 6-9 → Over 4; all 0-3 → Under 5', () => {
        //                0   1   2   3   4   5   6    7    8   9
        const high = [87, 87, 87, 87, 87, 87, 87, 100, 95, 96];
        expect(scannerSignals(history(high))[0]).toMatchObject({
            id: 'top-three',
            trade: { contract_type: 'DIGITOVER', digit: 4, duration: 1 },
        });
        const low = [100, 95, 87, 96, 87, 87, 87, 87, 87, 87];
        expect(scannerSignals(history(low))[0]).toMatchObject({
            id: 'top-three',
            trade: { contract_type: 'DIGITUNDER', digit: 5 },
        });
        // One of the three is digit 5: no setup.
        const mixed = [87, 87, 87, 87, 87, 96, 87, 100, 95, 87];
        expect(ids(history(mixed))).not.toContain('top-three');
    });

    it('a tie for third place counts every tied digit', () => {
        expect(topThreeDigits([1, 1, 1, 1, 1, 1, 5, 4, 3, 1])).toEqual([6, 7, 8]);
        expect(topThreeDigits([3, 1, 1, 1, 1, 1, 5, 4, 3, 1])).toEqual([0, 6, 7, 8]);
        const tied = [95, 85, 85, 85, 85, 85, 85, 100, 95, 100];
        expect(ids(history(tied))).not.toContain('top-three');
    });

    it('even digits all above 10.5% with three odd digits below 10% → Even', () => {
        //             0   1    2   3    4   5    6   7    8   9
        const even = [96, 80, 96, 80, 100, 80, 96, 90, 96, 86];
        expect(scannerSignals(history(even)).map(s => [s.id, s.trade.contract_type])).toContainEqual([
            'even-strong',
            'DIGITEVEN',
        ]);
        // Digit 8 at exactly 10.5% (94.5 is not a count; 94 of 900 = 10.44%) is not above it.
        const short = [96, 80, 96, 80, 100, 80, 96, 92, 94, 86];
        expect(ids(history(short))).not.toContain('even-strong');
        // Only two odd digits below 10%.
        const two = [95, 75, 95, 75, 95, 92, 95, 92, 95, 91];
        expect(ids(history(two))).not.toContain('even-strong');
    });

    it('digits 0, 1, 2 at 8% or lower and falling → Over 2', () => {
        //            0   1   2   3   4   5   6   7   8   9
        const low = [72, 70, 68, 99, 99, 99, 99, 98, 98, 98];
        // The 100 ticks that have just left the window were all 0/1/2, so each of them was higher before.
        const older = spread([34, 33, 33, 0, 0, 0, 0, 0, 0, 0]);
        const falling = history(low, older);
        expect(scannerSignals(falling)).toContainEqual({
            id: 'low-fading',
            trade: expect.objectContaining({ contract_type: 'DIGITOVER', digit: 2 }),
        });
        // Same percentages, but not falling: the ticks that left held none of them.
        expect(ids(history(low))).not.toContain('low-fading');
        // Digit 0 at 8.1% is too strong.
        const strong = [73, 70, 68, 99, 99, 99, 99, 98, 98, 97];
        expect(ids(history(strong, older))).not.toContain('low-fading');
    });

    it('digits 7, 8, 9 at 9% or lower and falling → Under 7', () => {
        //             0   1   2   3   4   5   6   7   8   9
        const high = [95, 95, 95, 95, 95, 95, 90, 81, 80, 79];
        const older = spread([0, 0, 0, 0, 0, 0, 0, 34, 33, 33]);
        expect(scannerSignals(history(high, older))).toContainEqual({
            id: 'high-fading',
            trade: expect.objectContaining({ contract_type: 'DIGITUNDER', digit: 7 }),
        });
        expect(ids(history(high))).not.toContain('high-fading');
    });

    it('last three digits odd → Even, even before the percentages are loaded', () => {
        expect(scannerSignals([2, 1, 3, 5])).toEqual([
            { id: 'odd-run', trade: expect.objectContaining({ contract_type: 'DIGITEVEN', duration: 1 }) },
        ]);
        expect(scannerSignals([1, 3, 4])).toEqual([]);
        expect(scannerSignals([1, 3])).toEqual([]);
        expect(ids(history(FLAT, undefined, [1, 3, 5]))).toEqual(['odd-run']);
    });

    it('only enabled setups trade, and the first match wins', () => {
        const high = [87, 87, 87, 87, 87, 87, 87, 100, 95, 96];
        const digits = history(high, undefined, [7, 9, 7]);
        expect(ids(digits)).toEqual(['top-three', 'odd-run']);
        expect(scannerRule()(digits)).toMatchObject({ contract_type: 'DIGITOVER', digit: 4 });
        expect(scannerRule(['odd-run'])(digits)).toMatchObject({ contract_type: 'DIGITEVEN' });
        expect(scannerRule([])(digits)).toBeNull();
    });
});
