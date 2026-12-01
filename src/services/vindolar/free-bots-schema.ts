/**
 * Free Bots managed by the site owner. Shared by the browser and the /api functions, so this
 * file must not import anything.
 */

export type TBotConfigValue = string | number;

/** Bot lists the owner manages; each page shows one. */
export const BOT_COLLECTIONS = ['free', 'premium', 'premium-ai', 'premium-ai-presets'] as const;
export type TBotCollection = (typeof BOT_COLLECTIONS)[number];

/** Lists a Bot Builder bot can be published to ("premium-ai-presets" holds the owner's preset settings). */
export const PUBLISH_COLLECTIONS: TBotCollection[] = ['free', 'premium', 'premium-ai'];

export const isBotCollection = (value: unknown): value is TBotCollection =>
    typeof value === 'string' && (BOT_COLLECTIONS as readonly string[]).includes(value);

/** What a Membership Bots card's button does. */
export const MEMBERSHIP_ACTIONS = ['purchase', 'view', 'display'] as const;
export type TMembershipAction = (typeof MEMBERSHIP_ACTIONS)[number];

export const MEMBERSHIP_THEMES = ['blue', 'teal', 'purple', 'green', 'orange', 'red', 'dark'] as const;
export type TMembershipTheme = (typeof MEMBERSHIP_THEMES)[number];

/** The sales card the owner fills in for a Membership bot. Every field is optional. */
export type TMembershipCard = {
    /** Small line above the name, e.g. "AI VERSION TWO ADVANCED". */
    tag?: string;
    /** Big figure on the right, e.g. "96%". */
    highlight?: string;
    /** Caption under it, e.g. "Accuracy". */
    highlight_label?: string;
    /** Empty means "On request". */
    price?: string;
    currency?: string;
    /** Label on the left of the price, e.g. "Purchase" or "Monthly". */
    price_label?: string;
    features?: string[];
    /** purchase: the button opens the purchase link; view: users can open the bot; display: no button. */
    action?: TMembershipAction;
    purchase_url?: string;
    button_text?: string;
    theme?: TMembershipTheme;
    /** Gold border, like a "most popular" plan. */
    featured?: boolean;
};

export type TStoredBot = {
    id: string;
    name: string;
    description: string;
    contract_label: string;
    market_label: string;
    /** A bundled strategy template filled in with these settings (see bot-loader). */
    config?: Record<string, TBotConfigValue>;
    /** Or a full Bot Builder workspace, saved from the builder. */
    xml?: string;
    /** Or a Bot Builder file stored on its own (uploaded .xml), loaded when someone opens the bot. */
    xml_url?: string;
    /** Hidden ("blocked") bots are only listed for the owner. */
    hidden?: boolean;
    /** Blocked bots stay visible to users but can't be loaded (only the owner can open them). */
    blocked?: boolean;
    /** Membership Bots only: the sales card (price, features, Purchase or View). */
    membership?: TMembershipCard;
    updated_at?: number;
    /**
     * Set by the server on the public list: users can see this bot but not get it (blocked, or a
     * Purchase / Display-only card), so its file was left out. Never stored.
     */
    locked?: boolean;
};

/** Only the owner may open this bot: it is blocked, or its sales card isn't "View". */
export const isLockedBot = (bot: TStoredBot) =>
    Boolean(bot.blocked) || Boolean(bot.membership && (bot.membership.action ?? 'view') !== 'view');

/**
 * The list as users get it: hidden bots and locked bots come without their bot file, so the file
 * can't be taken from the page. The owner gets the full list from the Admin tab.
 */
export const toPublicBots = (bots: TStoredBot[]): TStoredBot[] =>
    bots.map(bot => {
        if (!bot.hidden && !isLockedBot(bot)) return bot;
        const { xml, xml_url, config, ...rest } = bot;
        const has_file = Boolean(xml || xml_url || config);
        return has_file ? { ...rest, locked: true } : rest;
    });

export const FREE_BOT_LIMITS = {
    max_bots: 100,
    max_text: 60,
    max_description: 400,
    max_config_keys: 30,
    max_xml_chars: 400_000,
    /** Uploaded bot files are stored separately, so they may be bigger than inline workspaces. */
    max_file_chars: 2_000_000,
    /** Membership cards: generous, the limits only keep the stored list small. */
    max_card_text: 200,
    max_features: 30,
    max_url: 1000,
};

/** Purchase links may be a web page, WhatsApp/Telegram link, e-mail or phone number. */
export const isPurchaseUrl = (value: unknown): value is string => {
    if (typeof value !== 'string' || value.length > FREE_BOT_LIMITS.max_url) return false;
    try {
        return ['https:', 'http:', 'mailto:', 'tel:'].includes(new URL(value).protocol);
    } catch {
        return false;
    }
};

/** Uploaded bot files live in this project's Vercel Blob store (public, unguessable URLs). */
export const isBotFileUrl = (value: unknown): value is string => {
    if (typeof value !== 'string' || value.length > 500) return false;
    try {
        const url = new URL(value);
        return url.protocol === 'https:' && url.hostname.endsWith('.public.blob.vercel-storage.com');
    } catch {
        return false;
    }
};

/** Checks an uploaded Bot Builder file. Returns the cleaned XML or throws with a readable reason. */
export const checkBotFileXml = (value: unknown) => {
    if (typeof value !== 'string') throw new Error('The bot file is empty.');
    const xml = value.replace(/^\uFEFF/, '').trim();
    if (!xml.startsWith('<xml')) throw new Error('This is not a Deriv Bot file (it must start with <xml>).');
    if (!xml.includes('<block')) throw new Error('This bot file has no blocks.');
    if (xml.length > FREE_BOT_LIMITS.max_file_chars) throw new Error('This bot file is too large (over 2 MB).');
    return xml;
};

const cleanText = (value: unknown, field: string, max: number, required = true) => {
    const text = typeof value === 'string' ? value.trim() : '';
    if (required && !text) throw new Error(`${field} is required.`);
    if (text.length > max) throw new Error(`${field} must be at most ${max} characters.`);
    return text;
};

/** Checks a membership card and returns a clean copy (undefined when it is missing). */
export const sanitizeMembership = (input: unknown, name: string): TMembershipCard | undefined => {
    if (input === undefined || input === null) return undefined;
    if (typeof input !== 'object' || Array.isArray(input)) throw new Error(`The card of "${name}" is not valid.`);
    const raw = input as Record<string, unknown>;
    const { max_card_text, max_features, max_description } = FREE_BOT_LIMITS;
    const card: TMembershipCard = {};
    (['tag', 'highlight', 'highlight_label', 'price', 'currency', 'price_label', 'button_text'] as const).forEach(
        key => {
            const text = cleanText(raw[key], `"${key}" of "${name}"`, max_card_text, false);
            if (text) card[key] = text;
        }
    );
    if (raw.features !== undefined) {
        if (!Array.isArray(raw.features)) throw new Error(`Features of "${name}" must be a list.`);
        if (raw.features.length > max_features) throw new Error(`"${name}" has more than ${max_features} features.`);
        const features = raw.features
            .map(f => cleanText(f, `A feature of "${name}"`, max_description, false))
            .filter(Boolean);
        if (features.length) card.features = features;
    }
    if (raw.action !== undefined) {
        if (!(MEMBERSHIP_ACTIONS as readonly unknown[]).includes(raw.action))
            throw new Error(`The button of "${name}" is not valid.`);
        card.action = raw.action as TMembershipAction;
    }
    if (raw.purchase_url !== undefined && raw.purchase_url !== '') {
        if (!isPurchaseUrl(raw.purchase_url))
            throw new Error(`The purchase link of "${name}" must start with https://, http://, mailto: or tel:.`);
        card.purchase_url = raw.purchase_url;
    }
    if (raw.theme !== undefined) {
        if (!(MEMBERSHIP_THEMES as readonly unknown[]).includes(raw.theme))
            throw new Error(`The colour of "${name}" is not valid.`);
        card.theme = raw.theme as TMembershipTheme;
    }
    if (raw.featured === true) card.featured = true;
    return card;
};

/** Checks one bot from the owner and returns a clean copy. Throws with a readable message. */
export const sanitizeBot = (input: unknown, now = Date.now()): TStoredBot => {
    if (!input || typeof input !== 'object') throw new Error('Each bot must be an object.');
    const raw = input as Record<string, unknown>;
    const { max_text, max_description, max_config_keys, max_xml_chars } = FREE_BOT_LIMITS;

    const id = cleanText(raw.id, 'Bot id', max_text);
    if (!/^[a-z0-9][a-z0-9-]*$/.test(id)) throw new Error(`Bot id "${id}" may only use a-z, 0-9 and "-".`);
    const name = cleanText(raw.name, 'Name', max_text);
    const bot: TStoredBot = {
        id,
        name,
        description: cleanText(raw.description, `Description of "${name}"`, max_description, false),
        contract_label: cleanText(raw.contract_label, `Contract of "${name}"`, max_text, false),
        market_label: cleanText(raw.market_label, `Market of "${name}"`, max_text, false),
        updated_at: typeof raw.updated_at === 'number' && Number.isFinite(raw.updated_at) ? raw.updated_at : now,
    };
    if (raw.hidden === true) bot.hidden = true;
    if (raw.blocked === true) bot.blocked = true;
    const membership = sanitizeMembership(raw.membership, name);
    if (membership) bot.membership = membership;

    if (raw.config !== undefined) {
        if (!raw.config || typeof raw.config !== 'object' || Array.isArray(raw.config)) {
            throw new Error(`Settings of "${name}" must be an object.`);
        }
        const entries = Object.entries(raw.config as Record<string, unknown>);
        if (entries.length > max_config_keys) throw new Error(`"${name}" has too many settings.`);
        bot.config = {};
        entries.forEach(([key, value]) => {
            if (!/^[a-z_][a-z0-9_]*$/i.test(key)) throw new Error(`Setting "${key}" of "${name}" is not valid.`);
            if (typeof value === 'number' && Number.isFinite(value)) bot.config![key] = value;
            else if (typeof value === 'string' && value.length <= max_text) bot.config![key] = value;
            else throw new Error(`Setting "${key}" of "${name}" must be a number or short text.`);
        });
    }

    if (raw.xml !== undefined) {
        if (typeof raw.xml !== 'string' || !raw.xml.trim().startsWith('<xml')) {
            throw new Error(`"${name}" must contain a Bot Builder workspace (XML).`);
        }
        if (raw.xml.length > max_xml_chars) throw new Error(`"${name}" is too large to save.`);
        bot.xml = raw.xml;
    }

    if (raw.xml_url !== undefined) {
        if (!isBotFileUrl(raw.xml_url))
            throw new Error(`The bot file of "${name}" must be stored in this site's storage.`);
        bot.xml_url = raw.xml_url;
    }

    // A membership card may be a sales card only (the owner hands the bot over after purchase).
    if (!bot.config && !bot.xml && !bot.xml_url && !bot.membership) {
        throw new Error(`"${name}" needs strategy settings or a Bot Builder workspace.`);
    }
    return bot;
};

/** Checks the whole list the owner wants to publish. */
export const sanitizeBots = (input: unknown, now = Date.now()): TStoredBot[] => {
    if (!Array.isArray(input)) throw new Error('Bots must be a list.');
    if (input.length > FREE_BOT_LIMITS.max_bots) {
        throw new Error(`At most ${FREE_BOT_LIMITS.max_bots} bots can be published.`);
    }
    const bots = input.map(bot => sanitizeBot(bot, now));
    const ids = new Set<string>();
    bots.forEach(bot => {
        if (ids.has(bot.id)) throw new Error(`Two bots share the id "${bot.id}".`);
        ids.add(bot.id);
    });
    return bots;
};

/** Owner login IDs come from a comma-separated setting, e.g. "CR123456,DOT9521510". */
export const parseAdminIds = (setting: string | undefined) =>
    (setting ?? '')
        .split(',')
        .map(id => id.trim().toUpperCase())
        .filter(Boolean);

export const isAdminAccount = (account_ids: string[], setting: string | undefined) => {
    const admins = parseAdminIds(setting);
    return account_ids.some(id => admins.includes(String(id).trim().toUpperCase()));
};
