import { sanitizeBot, sanitizeBots } from '@/services/vindolar/free-bots-schema';

const card = {
    tag: 'AI Version Two',
    highlight: '96%',
    highlight_label: 'Accuracy',
    price: '',
    currency: 'USD',
    features: ['Over/Under Digit Strategy', '  ', 'Adaptive Stake Management'],
    action: 'purchase',
    purchase_url: 'https://wa.me/123',
    theme: 'teal',
    featured: true,
};

describe('membership cards', () => {
    it('keeps the card and drops empty text and empty features', () => {
        const bot = sanitizeBot({ id: 'ai-v2', name: 'AI Version Two', membership: card, xml: '<xml><block/></xml>' });
        expect(bot.membership).toEqual({
            tag: 'AI Version Two',
            highlight: '96%',
            highlight_label: 'Accuracy',
            currency: 'USD',
            features: ['Over/Under Digit Strategy', 'Adaptive Stake Management'],
            action: 'purchase',
            purchase_url: 'https://wa.me/123',
            theme: 'teal',
            featured: true,
        });
    });

    it('allows a sales card with no bot file, but not a plain bot without one', () => {
        expect(sanitizeBot({ id: 'card-only', name: 'Card only', membership: {} }).membership).toEqual({});
        expect(() => sanitizeBot({ id: 'empty', name: 'Empty' })).toThrow('needs strategy settings');
    });

    it('accepts web, e-mail and phone purchase links only', () => {
        const withLink = (purchase_url: string) =>
            sanitizeBot({ id: 'b', name: 'B', membership: { action: 'purchase', purchase_url } });
        expect(withLink('mailto:me@example.com').membership?.purchase_url).toBe('mailto:me@example.com');
        expect(withLink('tel:+100').membership?.purchase_url).toBe('tel:+100');
        expect(withLink('').membership?.purchase_url).toBeUndefined();
        expect(() => withLink('javascript:alert(1)')).toThrow('purchase link');
        expect(() => withLink('not a link')).toThrow('purchase link');
    });

    it('rejects unknown buttons and colours', () => {
        expect(() => sanitizeBot({ id: 'b', name: 'B', membership: { action: 'sell' } })).toThrow('button');
        expect(() => sanitizeBot({ id: 'b', name: 'B', membership: { theme: 'pink' } })).toThrow('colour');
    });

    it('keeps view and display-only cards in a list', () => {
        const bots = sanitizeBots([
            { id: 'a', name: 'A', membership: { action: 'view' }, xml: '<xml><block/></xml>' },
            { id: 'b', name: 'B', membership: { action: 'display' } },
        ]);
        expect(bots.map(b => b.membership?.action)).toEqual(['view', 'display']);
    });
});
