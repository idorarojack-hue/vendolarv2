/**
 * @jest-environment node
 */
import { list, put } from '@vercel/blob';
import handler from '../../bots';
import { isLockedBot, toPublicBots, TStoredBot } from '../../../src/services/vindolar/free-bots-schema';
import { writeBots } from '../free-bots-server';

jest.mock('@vercel/blob', () => ({ list: jest.fn(), put: jest.fn(), del: jest.fn() }));

const base = { description: '', contract_label: '', market_label: '' };
const open_bot: TStoredBot = { ...base, id: 'open', name: 'Open', xml_url: 'https://blob/open.xml' };
const blocked_bot: TStoredBot = { ...base, id: 'blocked', name: 'Blocked', xml_url: 'https://blob/b.xml', blocked: true };
const paid_bot: TStoredBot = {
    ...base,
    id: 'paid',
    name: 'Paid',
    xml_url: 'https://blob/paid.xml',
    membership: { action: 'purchase', price: '50' },
};
const view_card: TStoredBot = {
    ...base,
    id: 'view',
    name: 'View card',
    xml_url: 'https://blob/view.xml',
    membership: { action: 'view' },
};
const hidden_bot: TStoredBot = { ...base, id: 'hidden', name: 'Hidden', xml: '<xml/>', hidden: true };
const all = [open_bot, blocked_bot, paid_bot, view_card, hidden_bot];

const response = () => {
    const res: any = { headers: {} as Record<string, string> };
    res.status = jest.fn((code: number) => {
        res.code = code;
        return res;
    });
    res.setHeader = jest.fn((name: string, value: string) => {
        res.headers[name] = value;
    });
    res.json = jest.fn((body: unknown) => {
        res.body = body;
    });
    return res;
};

/** Blob storage holds `all`; the Deriv accounts API knows `ids` for any token. */
const mockServer = (ids: string[] = []) => {
    (list as jest.Mock).mockResolvedValue({ blobs: [{ url: 'https://blob/list', uploadedAt: '2026-01-01T00:00:00Z' }] });
    global.fetch = jest.fn(async (url: string) =>
        url === 'https://blob/list'
            ? { ok: true, status: 200, json: async () => all }
            : { ok: true, status: 200, json: async () => ({ data: ids.map(account_id => ({ account_id })) }) }
    ) as unknown as typeof fetch;
};

describe('locked bots', () => {
    it('counts blocked bots and Purchase / Display-only cards as locked', () => {
        expect(isLockedBot(open_bot)).toBe(false);
        expect(isLockedBot(view_card)).toBe(false);
        expect(isLockedBot(blocked_bot)).toBe(true);
        expect(isLockedBot(paid_bot)).toBe(true);
        expect(isLockedBot({ ...base, id: 'd', name: 'd', membership: { action: 'display' } })).toBe(true);
    });

    it('leaves the files of locked and hidden bots out of the public list', () => {
        const by_id = Object.fromEntries(toPublicBots(all).map(bot => [bot.id, bot]));
        expect(by_id.open.xml_url).toBe('https://blob/open.xml');
        expect(by_id.view.xml_url).toBe('https://blob/view.xml');
        for (const id of ['blocked', 'paid', 'hidden']) {
            expect(by_id[id].xml_url).toBeUndefined();
            expect(by_id[id].xml).toBeUndefined();
            expect(by_id[id].locked).toBe(true);
        }
        // The card itself (name, price) is still there for users to see.
        expect(by_id.paid.membership?.price).toBe('50');
    });
});

describe('GET /api/bots', () => {
    const saved = { ...process.env };
    beforeEach(() => {
        process.env.BLOB_READ_WRITE_TOKEN = 'test';
        process.env.VINDOLAR_ADMIN_LOGINIDS = 'CR111';
        jest.clearAllMocks();
    });
    afterEach(() => {
        process.env = { ...saved };
    });

    it('gives users the public list without locked bot files', async () => {
        mockServer();
        const res = response();
        await handler({ method: 'GET', query: { collection: 'premium-ai' }, headers: {} }, res);
        expect(res.code).toBe(200);
        const files = (res.body.bots as TStoredBot[]).map(bot => bot.xml_url ?? null);
        expect(files).toEqual(['https://blob/open.xml', null, null, 'https://blob/view.xml', null]);
    });

    it('gives the owner the full list', async () => {
        mockServer(['CR111']);
        const res = response();
        await handler(
            { method: 'GET', query: { collection: 'premium-ai', view: 'owner' }, headers: { authorization: 'Bearer t' } },
            res
        );
        expect(res.code).toBe(200);
        expect(res.body.bots).toEqual(all);
    });

    it('refuses the full list to anyone else', async () => {
        mockServer(['CR999']);
        const res = response();
        await handler(
            { method: 'GET', query: { collection: 'premium-ai', view: 'owner' }, headers: { authorization: 'Bearer t' } },
            res
        );
        expect(res.code).toBe(403);
        expect(res.body.bots).toBeUndefined();
    });
});

describe('saving', () => {
    beforeEach(() => {
        process.env.BLOB_READ_WRITE_TOKEN = 'test';
        jest.clearAllMocks();
    });

    it('refuses a public list, which would delete the locked bots files', async () => {
        await expect(writeBots(toPublicBots(all))).rejects.toMatchObject({ status: 409 });
        expect(put).not.toHaveBeenCalled();
    });
});
