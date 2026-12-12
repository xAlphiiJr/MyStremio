// MyStremio: GitHub link and "Update now" for the Help page. The shell answers on mystremio-update-status.

import React, { useEffect, useState } from 'react';
import { usePlatform } from 'stremio/common';
import { useMsT } from 'stremio/common/mystremioI18n';
import { Group, LinkRow, Row, RowButton } from '../components';

const STATUS_LABELS: Record<string, string> = {
    checking: 'Checking for updates…',
    installing: 'Installing update…',
    latest: 'Up to date, check again',
    error: 'Update failed, try again',
};

const AboutMyStremio = () => {
    const msT = useMsT();
    const { shell } = usePlatform();
    const [status, setStatus] = useState('');
    const busy = status === 'checking' || status === 'installing';

    useEffect(() => {
        if (!shell.active) return;
        const onStatus = (value: unknown) => setStatus(String(value || ''));
        shell.on('mystremio-update-status', onStatus);
        return () => shell.off('mystremio-update-status', onStatus);
    }, [shell]);

    const onUpdate = () => {
        if (busy) return;
        setStatus('checking');
        shell.send('mystremio-update-now');
    };

    return (
        <Group title={'MyStremio'}>
            <LinkRow label={msT('MyStremio on GitHub')} href={'https://github.com/xAlphiiJr/MyStremio'} />
            {
                shell.active &&
                    <Row rowId={'msUpdate'} label={msT('Update MyStremio')}>
                        <RowButton label={STATUS_LABELS[status] ? msT(STATUS_LABELS[status]) : msT('Update now')} variant={'primary'} disabled={busy} onClick={onUpdate} />
                    </Row>
            }
        </Group>
    );
};

export default AboutMyStremio;
