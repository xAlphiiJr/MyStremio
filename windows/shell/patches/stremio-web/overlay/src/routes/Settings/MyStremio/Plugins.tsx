// MyStremio: API keys shared by plugins, and the plugin list with per-plugin settings from each schema.

import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import classNames from 'classnames';
import Icon from '@stremio/stremio-icons/react';
import { useMediaQuery } from 'stremio/common';
import screenSizes from 'stremio/common/screen-sizes.less';
import { BottomSheet, Button, MultiselectMenu, Toggle } from 'stremio/components';
import { useMsT } from 'stremio/common/mystremioI18n';
import { Group, Row, RowButton } from '../components';
import settingsStyles from '../Settings.less';
import { useCustom } from './bridge';
import styles from './MyStremio.less';

type Field = {
    key: string,
    label?: string,
    group?: string,
    type?: 'toggle' | 'select' | 'input' | string,
    inputType?: string,
    placeholder?: string,
    defaultValue?: unknown,
    options?: { value: unknown, label?: string }[],
};

type Plugin = {
    fileRef: string,
    baseName: string,
    category: string,
    label: string,
    description: string,
    schema: Field[],
    config: Record<string, unknown>,
};

type ApiKeyService = {
    id: string,
    label: string,
    docsUrl?: string,
    fieldKeys?: string[],
    usedBy?: string[],
    value?: string,
    isSet?: boolean,
};

const CATEGORIES = [
    { id: 'player', label: 'Player' },
    { id: 'interface', label: 'Interface' },
    { id: 'metadata', label: 'Metadata' },
    { id: 'addons', label: 'Addons' },
    { id: 'utilities', label: 'Utilities' },
];

const CACHE_KEY = 'mystremioSettingsCache';
const HIDDEN = new Set(['hero-div']);

const str = (value: unknown, fallback = '') => typeof value === 'string' ? value : value === null || value === undefined ? fallback : String(value);
const fileName = (ref: string) => str(ref).replace(/\\/g, '/').split('/').pop() ?? '';
const baseNameOf = (ref: string) => fileName(ref).replace(/\.plugin\.js$/i, '');
const isApiKeyField = (key: string) => /apikey|api_key|token$/i.test(key);

const API_KEYS = 'API Keys';

// Fields by their `group`, in schema order; API keys always form the last group.
const groupFields = (schema: Field[]) => {
    const groups: { title: string, fields: Field[] }[] = [];
    const sorted = [...schema.filter(({ key }) => !isApiKeyField(key)), ...schema.filter(({ key }) => isApiKeyField(key))];
    for (const field of sorted) {
        const title = isApiKeyField(field.key) ? API_KEYS : field.group ?? '';
        const group = groups.find((entry) => entry.title === title);
        if (group) group.fields.push(field);
        else groups.push({ title, fields: [field] });
    }
    return groups;
};

const readCache = (): Plugin[] => {
    try {
        const cached = JSON.parse(localStorage.getItem(CACHE_KEY) || '[]');
        return Array.isArray(cached) ? cached.filter((plugin) => plugin && plugin.fileRef) : [];
    } catch (_) {
        return [];
    }
};

const loadPlugins = async (api: any, previous: Plugin[]): Promise<Plugin[]> => {
    const refs: string[] = await api.listPlugins();
    return Promise.all(refs.map(async (fileRef) => {
        const baseName = baseNameOf(fileRef);
        const [meta, schema, config] = await Promise.all([
            api.getMetadata(fileRef).catch(() => null),
            api.getRegisteredSettings(baseName).catch(() => []),
            api.getPluginConfig(baseName).catch(() => ({})),
        ]);
        const prev = previous.find((plugin) => plugin.fileRef === fileRef);
        const fields = Array.isArray(schema) ? schema : [];
        return {
            fileRef,
            baseName,
            category: str(meta?.category || str(fileRef).replace(/\\/g, '/').split('/')[0] || 'utilities').toLowerCase(),
            label: str(meta?.name, baseName),
            description: str(meta?.description) || [meta?.version ? `v${meta.version}` : '', str(meta?.author)].filter(Boolean).join(' · '),
            // Plugins register their schema when they run; keep the last known one until they do.
            schema: fields.length ? fields : prev?.schema ?? [],
            config: config ?? {},
        };
    }));
};

const ApiKeyRow = ({ service, onSave }: { service: ApiKeyService, onSave: (id: string, value: string) => void }) => {
    const msT = useMsT();
    const [revealed, setRevealed] = useState(false);
    const label = msT(service.label);
    const usedBy = service.usedBy?.length ? msT('Used by {plugins}', { plugins: service.usedBy.map((name) => msT(name)).join(', ') }) : undefined;

    return (
        <Row rowId={`msKey-${service.id}`} label={label} description={usedBy} control={'wide'} stackOnPhone={true}>
            <input
                className={styles['input']}
                type={revealed ? 'text' : 'password'}
                defaultValue={service.value ?? ''}
                placeholder={msT('Missing')}
                aria-label={msT('{service} API key', { service: label })}
                autoComplete={'off'}
                spellCheck={false}
                tabIndex={0}
                onBlur={(event) => {
                    const value = event.currentTarget.value.trim();
                    if (value !== (service.value ?? '')) onSave(service.id, value);
                }}
                onKeyDown={(event) => event.key === 'Enter' && event.currentTarget.blur()}
            />
            <Button
                className={classNames(styles['icon-button'], { [styles['active']]: revealed })}
                title={revealed ? msT('Hide API key') : msT('Show API key')}
                aria-pressed={revealed}
                tabIndex={0}
                onClick={() => setRevealed(!revealed)}
            >
                <Icon className={styles['icon']} name={revealed ? 'eye-off' : 'eye'} />
            </Button>
            {
                service.docsUrl &&
                    <Button className={styles['icon-button']} title={msT('Get a {service} API key', { service: label })} href={service.docsUrl} target={'_blank'} tabIndex={0}>
                        <Icon className={styles['icon']} name={'open-in-browser'} />
                    </Button>
            }
        </Row>
    );
};

type SettingsPanelProps = {
    plugin: Plugin | null,
    opener: HTMLElement | null,
    autoFocus: boolean,
    onClose: () => void,
    renderField: (plugin: Plugin, field: Field) => React.ReactNode,
};

// Beside the list, so the list stays visible and usable; a bottom sheet where there is no room for both.
const SettingsPanel = ({ plugin, opener, autoFocus, onClose, renderField }: SettingsPanelProps) => {
    const { t } = useTranslation();
    const msT = useMsT();
    const narrow = useMediaQuery(`(max-width: ${screenSizes.xsmall})`);
    const panelRef = useRef<HTMLElement>(null);
    // The sheet still shows the plugin while it slides out.
    const lastPlugin = useRef(plugin);
    if (plugin) lastPlugin.current = plugin;
    const shown = plugin ?? lastPlugin.current;
    const ref = plugin?.fileRef;

    // Leaving a text field saves it, so move the focus before the field goes away.
    const close = useCallback(() => {
        opener?.focus({ preventScroll: true });
        onClose();
    }, [opener, onClose]);

    // Starts level with the clicked plugin, moved up as far as needed to stay fully on screen.
    useLayoutEffect(() => {
        const place = () => {
            const panel = panelRef.current;
            const row = opener?.closest('[data-row]')?.getBoundingClientRect();
            const area = panel?.parentElement?.getBoundingClientRect();
            if (!panel || !row || !area) return;
            const { marginTop, marginBottom } = getComputedStyle(panel);
            const highest = area.top + parseFloat(marginTop);
            const lowest = area.bottom - parseFloat(marginBottom) - panel.offsetHeight;
            const top = Math.max(highest, Math.min(row.top, lowest));
            panel.style.top = `${top - highest}px`;
            panel.style.transformOrigin = `left ${row.top + row.height / 2 - top}px`;
        };
        place();
        window.addEventListener('resize', place);
        return () => window.removeEventListener('resize', place);
    }, [ref, opener, narrow]);

    useEffect(() => {
        if (ref && autoFocus && !narrow) panelRef.current?.querySelector<HTMLElement>('[tabindex="0"]')?.focus();
    }, [ref, autoFocus, narrow]);

    useEffect(() => {
        if (!ref || narrow) return;
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape' && !event.defaultPrevented) close();
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [ref, narrow, close]);

    if (!shown) return null;
    const title = msT('{plugin} settings', { plugin: msT(shown.label) });
    const fields = (
        <div key={shown.fileRef} className={styles['field-groups']}>
            {
                groupFields(shown.schema).map((group) => (
                    <Group
                        key={group.title}
                        className={styles['field-group']}
                        title={group.title ? msT(group.title) : undefined}
                        description={group.title === API_KEYS ? msT('Set it under API Keys at the top of this page') : undefined}
                    >
                        {group.fields.map((field) => renderField(shown, field))}
                    </Group>
                ))
            }
        </div>
    );

    if (narrow) {
        return (
            <BottomSheet title={msT(shown.label)} ariaLabel={title} show={plugin !== null} onCloseRequest={close} closeOnContentClick={false} closeOnOrientationChange={false}>
                {fields}
            </BottomSheet>
        );
    }

    const container = opener?.closest(`.${settingsStyles['settings-content']}`);
    if (!plugin || !container) return null;
    return createPortal(
        <aside key={plugin.fileRef} ref={panelRef} className={styles['flyout']} role={'dialog'} aria-label={title}>
            <div className={styles['flyout-header']}>
                <div className={styles['flyout-title']}>{msT(plugin.label)}</div>
                <Button className={styles['icon-button']} title={t('BUTTON_CLOSE')} tabIndex={0} onClick={close}>
                    <Icon className={styles['icon']} name={'close'} />
                </Button>
            </div>
            <div className={styles['flyout-body']}>{fields}</div>
        </aside>,
        container,
    );
};

const Plugins = () => {
    const msT = useMsT();
    const { custom, version } = useCustom();
    const [plugins, setPlugins] = useState<Plugin[]>(readCache);
    const [enabled, setEnabled] = useState<string[]>([]);
    const [services, setServices] = useState<ApiKeyService[]>([]);
    const [expanded, setExpanded] = useState<string | null>(null);
    const [opener, setOpener] = useState<{ element: HTMLElement, keyboard: boolean } | null>(null);
    const [busy, setBusy] = useState(false);
    const closeSettings = useCallback(() => setExpanded(null), []);

    useEffect(() => {
        if (!custom) return;
        let cancelled = false;
        setEnabled(custom.helpers.getEnabledPlugins?.() ?? []);
        loadPlugins(custom.api, readCache())
            .then((loaded) => {
                if (cancelled) return;
                setPlugins(loaded);
                // API keys stay in the shell's settings file only.
                localStorage.setItem(CACHE_KEY, JSON.stringify(loaded, (key, value) => isApiKeyField(key) ? undefined : value));
            })
            .catch((error) => console.error('[MyStremio] cannot load plugins', error));
        custom.api.listApiKeyServices?.()
            .then((result: any) => !cancelled && setServices(Array.isArray(result) ? result : result?.services ?? []))
            .catch(() => !cancelled && setServices([]));
        return () => {
            cancelled = true;
        };
    }, [custom, version]);

    const isEnabled = useCallback((plugin: Plugin) => enabled.some((ref) => {
        return str(ref).replace(/\\/g, '/') === plugin.fileRef.replace(/\\/g, '/') || fileName(ref) === fileName(plugin.fileRef);
    }), [enabled]);

    const togglePlugin = useCallback((plugin: Plugin) => {
        if (!custom || busy) return;
        setBusy(true);
        const run = isEnabled(plugin) ? custom.helpers.disablePlugin : custom.helpers.enablePlugin;
        Promise.resolve(run?.call(custom.helpers, plugin.fileRef))
            .catch((error) => console.error('[MyStremio] plugin toggle failed', error))
            .finally(() => {
                setBusy(false);
                setEnabled(custom.helpers.getEnabledPlugins?.() ?? []);
            });
    }, [custom, busy, isEnabled]);

    const saveSetting = useCallback((plugin: Plugin, key: string, value: unknown) => {
        setPlugins((prev) => prev.map((entry) => entry.fileRef === plugin.fileRef ? { ...entry, config: { ...entry.config, [key]: value } } : entry));
        custom?.api.saveSetting(plugin.baseName, key, value);
    }, [custom]);

    const saveApiKey = useCallback((id: string, value: string) => {
        if (!custom?.api.setApiKey) return;
        custom.api.setApiKey(id, value)
            .then(() => setServices((prev) => prev.map((service) => service.id === id ? { ...service, value, isSet: value.length > 0 } : service)))
            .catch((error: unknown) => console.error('[MyStremio] cannot save API key', error));
    }, [custom]);

    const openPluginsFolder = useCallback(async () => {
        if (!custom) return;
        const paths = await custom.api.getPaths?.().catch(() => null);
        custom.api.openFolder(str(paths?.pluginsPath));
    }, [custom]);

    const groups = useMemo(() => {
        const visible = plugins.filter(({ baseName }) => !HIDDEN.has(baseName));
        const known = CATEGORIES.map(({ id }) => id);
        // No [...new Set()]: the build turns it into ES5, which gives an empty list.
        const extra = visible.map(({ category }) => category)
            .filter((id, index, all) => !known.includes(id) && all.indexOf(id) === index)
            .map((id) => ({ id, label: id.charAt(0).toUpperCase() + id.slice(1) }));
        return [...CATEGORIES, ...extra]
            .map((category) => ({
                ...category,
                plugins: visible.filter((plugin) => plugin.category === category.id).sort((a, b) => a.label.localeCompare(b.label)),
            }))
            .filter((category) => category.plugins.length > 0);
    }, [plugins]);

    const renderField = (plugin: Plugin, field: Field) => {
        const label = field.label ? msT(field.label) : field.key;
        const value = plugin.config[field.key] ?? field.defaultValue;
        const rowProps = { className: styles['field'], label };
        const stackedProps = { className: classNames(styles['field'], styles['stacked']), label };

        if (isApiKeyField(field.key)) {
            const service = services.find(({ fieldKeys }) => fieldKeys?.includes(field.key));
            const set = service ? service.isSet : str(value).trim().length > 0;
            return (
                <Row key={field.key} {...rowProps} variant={'thin'}>
                    <div className={classNames(styles['value'], { [styles['missing']]: !set })}>{set ? msT('Set') : msT('Missing')}</div>
                </Row>
            );
        }

        if (field.type === 'toggle') {
            return (
                <Row key={field.key} {...rowProps} variant={'thin'}>
                    <Toggle aria-label={label} checked={Boolean(value)} tabIndex={0} onClick={() => saveSetting(plugin, field.key, !value)} />
                </Row>
            );
        }

        if (field.type === 'select' && field.options?.length) {
            const options = field.options.map((option) => ({ value: String(option.value), label: option.label ? msT(option.label) : str(option.value) }));
            return (
                <Row key={field.key} {...stackedProps}>
                    <MultiselectMenu
                        className={'multiselect'}
                        portal={true}
                        options={options}
                        value={str(value, options[0].value)}
                        onSelect={(next: string) => saveSetting(plugin, field.key, next)}
                    />
                </Row>
            );
        }

        return (
            <Row key={field.key} {...stackedProps}>
                <input
                    className={styles['input']}
                    type={field.inputType || 'text'}
                    defaultValue={str(value)}
                    placeholder={field.placeholder ? msT(field.placeholder) : ''}
                    aria-label={label}
                    autoComplete={'off'}
                    tabIndex={0}
                    onBlur={(event) => {
                        const next = event.currentTarget.value;
                        if (next !== str(value)) saveSetting(plugin, field.key, next);
                    }}
                    onKeyDown={(event) => event.key === 'Enter' && event.currentTarget.blur()}
                />
            </Row>
        );
    };

    return (
        <React.Fragment>
            {
                services.length > 0 &&
                    <Group rowId={'msApiKeys'} title={msT('API Keys')} description={msT('Shared by every plugin that needs them. Keys are stored on this device.')}>
                        {services.map((service) => <ApiKeyRow key={service.id} service={service} onSave={saveApiKey} />)}
                    </Group>
            }
            {
                groups.map((category) => (
                    <Group key={category.id} title={msT(category.label)}>
                        {
                            category.plugins.map((plugin) => {
                                const open = expanded === plugin.fileRef;
                                return (
                                    <Row key={plugin.fileRef} className={classNames({ [styles['selected']]: open })} rowId={`msPlugin-${plugin.baseName}`} label={msT(plugin.label)} description={plugin.description ? msT(plugin.description) : undefined}>
                                        {
                                            plugin.schema.length > 0 &&
                                                <Button
                                                    className={classNames(styles['icon-button'], { [styles['active']]: open })}
                                                    title={open ? msT('Hide settings') : msT('{plugin} settings', { plugin: msT(plugin.label) })}
                                                    aria-expanded={open}
                                                    tabIndex={0}
                                                    onClick={(event) => {
                                                        setOpener({ element: event.currentTarget, keyboard: event.detail === 0 });
                                                        setExpanded(open ? null : plugin.fileRef);
                                                    }}
                                                >
                                                    <Icon className={styles['icon']} name={'settings-outline'} />
                                                </Button>
                                        }
                                        <Toggle aria-label={msT(plugin.label)} checked={isEnabled(plugin)} disabled={busy} tabIndex={0} onClick={() => togglePlugin(plugin)} />
                                    </Row>
                                );
                            })
                        }
                    </Group>
                ))
            }
            <SettingsPanel
                plugin={plugins.find(({ fileRef }) => fileRef === expanded) ?? null}
                opener={opener?.element ?? null}
                autoFocus={opener?.keyboard ?? false}
                onClose={closeSettings}
                renderField={renderField}
            />
            <Group>
                <Row rowId={'msPluginsFolder'} label={msT('Plugins folder')} description={msT('Drop .plugin.js files here, then reload MyStremio')}>
                    <RowButton label={msT('Open folder')} onClick={openPluginsFolder} disabled={!custom} />
                </Row>
            </Group>
        </React.Fragment>
    );
};

export default Plugins;
