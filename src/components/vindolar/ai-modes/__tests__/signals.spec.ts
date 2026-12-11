import { findSignals } from '../signals';

// Builds quotes whose last digits follow the given sequence
const quotes = (digits: number[]) => digits.map(digit => 100 + digit / 100);
const repeat = (pattern: number[], times: number) => Array.from({ length: times }, () => pattern).flat();
const rules = (digits: number[]) => findSignals(quotes(digits), 2).map(signal => signal.rule);

describe('findSignals', () => {
    it('signals Even after three odd digits in a row', () => {
        const [signal] = findSignals(quotes([2, 1, 3, 5]), 2);
        expect(signal).toMatchObject({ rule: 'three_odd', trade_type: 'even_odd', side_index: 0 });
        expect(rules([1, 3, 4])).toEqual([]);
    });

    it('skips percentage rules on a short window', () => {
        expect(rules(repeat([6, 7, 8], 10))).toEqual([]);
    });

    it('signals Over 5 when the top three digits are all 6-9', () => {
        const signals = findSignals(quotes(repeat([6, 7, 8, 6, 7, 8, 0, 2, 4, 6], 10)), 2);
        expect(signals).toContainEqual({ rule: 'top_high', trade_type: 'over_under', side_index: 0, digit: 5 });
    });

    it('signals Under 4 when the top three digits are all 0-3', () => {
        const signals = findSignals(quotes(repeat([0, 1, 2, 0, 1, 2, 4, 6, 8, 0], 10)), 2);
        expect(signals).toContainEqual({ rule: 'top_low', trade_type: 'over_under', side_index: 1, digit: 4 });
    });

    it('does not signal a band when a digit outside it ties for third', () => {
        expect(rules(repeat([6, 7, 8, 2, 4], 20))).not.toContain('top_high');
    });

    it('signals Even when every even digit is strong and three odd digits are weak', () => {
        // Evens 12% each, 1 and 3 at 16%, the other odd digits under 10%
        const window = repeat([0, 2, 4, 6, 8, 1, 3, 0, 2, 4, 6, 8, 1, 3, 0, 2, 4, 6, 8, 1, 3, 5, 7, 9, 1], 4);
        expect(rules([...window, 4])).toContain('even_strong');
    });

    it('signals Over 2 only when digits 0-2 are weak and fading', () => {
        const older = repeat([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 3, 4, 5, 6, 7, 8, 9, 3, 4, 5], 3);
        const newer = repeat([3, 4, 5, 6, 7, 8, 9, 3, 4, 6], 6);
        expect(findSignals(quotes([...older, ...newer]), 2)).toContainEqual({
            rule: 'low_fading',
            trade_type: 'over_under',
            side_index: 0,
            digit: 2,
        });
        // Same shares, but growing rather than fading
        expect(rules([...newer, ...older, 4])).not.toContain('low_fading');
    });

    it('signals Under 7 when digits 7-9 are weak and fading', () => {
        const older = repeat([7, 8, 9, 0, 1, 2, 3, 4, 5, 6, 0, 1, 2, 3, 4, 5, 6, 0, 1, 2], 3);
        const newer = repeat([0, 1, 2, 3, 4, 5, 6, 0, 2, 4], 6);
        expect(findSignals(quotes([...older, ...newer]), 2)).toContainEqual({
            rule: 'high_fading',
            trade_type: 'over_under',
            side_index: 1,
            digit: 7,
        });
    });

    it('signals the Under 7 setup only when 7-9 fade and the top three digits are all 0-3', () => {
        const older = repeat([7, 8, 9, 0, 1, 2, 3, 4, 5, 6, 0, 1, 2, 0, 1, 2, 0, 1, 2, 3], 3);
        const newer = repeat([0, 1, 2, 3, 4, 5, 6, 0, 1, 2], 6);
        expect(findSignals(quotes([...older, ...newer]), 2)).toContainEqual({
            rule: 'setup_under',
            trade_type: 'over_under',
            side_index: 1,
            digit: 7,
        });
        // 7-9 weak and fading, but digit 4 is among the most frequent
        const mixed_older = repeat([7, 8, 9, 0, 1, 2, 3, 4, 5, 6, 0, 1, 2, 3, 4, 5, 6, 0, 1, 2], 3);
        const mixed_newer = repeat([0, 1, 2, 3, 4, 5, 6, 0, 2, 4], 6);
        const mixed = rules([...mixed_older, ...mixed_newer]);
        expect(mixed).toContain('high_fading');
        expect(mixed).not.toContain('setup_under');
    });
});
