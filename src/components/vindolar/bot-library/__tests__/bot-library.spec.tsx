import { render, screen, waitFor } from '@testing-library/react';
import { fetchOwnerBots, fetchPublishedBots, useOwner } from '@/services/vindolar/free-bots-api';
import { toPublicBots, TStoredBot } from '@/services/vindolar/free-bots-schema';
import BotLibrary from '../bot-library';

jest.mock('@deriv-com/translations', () => ({
    localize: (text: string, values?: Record<string, unknown>) =>
        text.replace(/{{(\w+)}}/g, (_m, key) => String(values?.[key] ?? '')),
}));
jest.mock('@/hooks/useStore', () => ({
    useStore: () => ({ quick_strategy: {}, dashboard: { setActiveTab: jest.fn() }, client: { loginid: 'CR1' } }),
}));
jest.mock('@/external/bot-skeleton', () => ({ load: jest.fn(), save_types: { LOCAL: 'local' } }));
jest.mock('@/services/vindolar/bot-loader', () => ({ loadBot: jest.fn(), STRATEGY_LABELS: {} }));
jest.mock('@/services/vindolar/free-bots-api', () => ({
    fetchBotXml: jest.fn(),
    fetchOwnerBots: jest.fn(),
    fetchPublishedBots: jest.fn(),
    publishBots: jest.fn(),
    storeBotFile: jest.fn(),
    useOwner: jest.fn(),
}));

const base = { description: '', contract_label: '', market_label: '' };
const bots: TStoredBot[] = [
    { ...base, id: 'open', name: 'Open Bot', xml_url: 'https://blob/open.xml' },
    { ...base, id: 'blocked', name: 'Blocked Bot', xml_url: 'https://blob/b.xml', blocked: true },
    { ...base, id: 'hidden', name: 'Hidden Bot', xml_url: 'https://blob/h.xml', hidden: true },
];

const asOwner = (is_admin: boolean) =>
    (useOwner as jest.Mock).mockReturnValue({ is_admin, storage_ready: true, checked: true });

describe('BotLibrary', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        (fetchPublishedBots as jest.Mock).mockResolvedValue(toPublicBots(bots));
        (fetchOwnerBots as jest.Mock).mockResolvedValue(bots);
    });

    it('users see the list without owner controls, blocked bots locked and hidden ones gone', async () => {
        asOwner(false);
        render(<BotLibrary collection='free' />);
        await screen.findByText('Open Bot');
        expect(screen.queryByText('Hidden Bot')).not.toBeInTheDocument();
        expect(screen.queryByText('Edit')).not.toBeInTheDocument();
        expect(screen.queryByText('Owner')).not.toBeInTheDocument();
        expect(screen.getByRole('button', { name: /^Blocked/ })).toBeDisabled();
        expect(fetchOwnerBots).not.toHaveBeenCalled();
    });

    it('the owner gets the same page, but can load the blocked bot', async () => {
        asOwner(true);
        render(<BotLibrary collection='free' />);
        await screen.findByText('Blocked Bot');
        expect(screen.queryByText('Hidden Bot')).not.toBeInTheDocument();
        expect(screen.queryByText('Edit')).not.toBeInTheDocument();
        expect(screen.queryByText('Owner')).not.toBeInTheDocument();
        const load_buttons = screen.getAllByRole('button', { name: /^Load bot/ });
        expect(load_buttons).toHaveLength(2);
        load_buttons.forEach(button => expect(button).toBeEnabled());
    });

    it('the Admin tab shows every bot with the editing controls', async () => {
        asOwner(true);
        render(<BotLibrary collection='free' manage />);
        await screen.findByText('Hidden Bot');
        expect(screen.getByText('Owner')).toBeInTheDocument();
        expect(screen.getAllByText('Edit')).toHaveLength(3);
        expect(fetchOwnerBots).toHaveBeenCalledWith('free');
    });

    it('the Admin view shows nothing to anyone else', async () => {
        asOwner(false);
        const { container } = render(<BotLibrary collection='free' manage />);
        await waitFor(() => expect(container).toBeEmptyDOMElement());
        expect(fetchOwnerBots).not.toHaveBeenCalled();
    });

    it('editing stays off when the full list cannot be loaded', async () => {
        asOwner(true);
        (fetchOwnerBots as jest.Mock).mockRejectedValue(new Error('Only the site owner can change bots.'));
        render(<BotLibrary collection='free' manage />);
        await screen.findByText(/Editing is off until the list loads/);
        screen.getAllByText('Edit').forEach(button => expect(button).toBeDisabled());
    });
});
