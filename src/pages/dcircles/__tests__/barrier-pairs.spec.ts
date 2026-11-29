import { BARRIER_PAIRS, findBarrierPair, sidePercent, sideWins } from '../barrier-pairs';

describe('DCircles barrier pairs', () => {
    it('offers the nine Over/Under splits plus the three extra pairs', () => {
        expect(BARRIER_PAIRS).toHaveLength(12);
        expect(BARRIER_PAIRS.slice(9).map(p => p.id)).toEqual(['over2-over5', 'under7-under4', 'under7-under5']);
    });

    it('reads old numeric saves and falls back to Over 4 / Under 5', () => {
        expect(findBarrierPair(2).left).toEqual({ kind: 'over', digit: 2 });
        expect(findBarrierPair('under7-under5').right).toEqual({ kind: 'under', digit: 5 });
        expect(findBarrierPair('nonsense').id).toBe('4');
    });

    it('counts wins for each side', () => {
        expect(sideWins({ kind: 'over', digit: 2 }, 3)).toBe(true);
        expect(sideWins({ kind: 'over', digit: 2 }, 2)).toBe(false);
        expect(sideWins({ kind: 'under', digit: 7 }, 6)).toBe(true);
        expect(sideWins({ kind: 'under', digit: 7 }, 7)).toBe(false);
        // One tick of every digit: Over 2 wins 7 of 10, Over 5 wins 4, Under 7 wins 7, Under 4 wins 4.
        const counts = new Array(10).fill(1);
        expect(sidePercent({ kind: 'over', digit: 2 }, counts)).toBe(70);
        expect(sidePercent({ kind: 'over', digit: 5 }, counts)).toBe(40);
        expect(sidePercent({ kind: 'under', digit: 7 }, counts)).toBe(70);
        expect(sidePercent({ kind: 'under', digit: 4 }, counts)).toBe(40);
        expect(sidePercent({ kind: 'under', digit: 5 }, new Array(10).fill(0))).toBe(0);
    });
});
