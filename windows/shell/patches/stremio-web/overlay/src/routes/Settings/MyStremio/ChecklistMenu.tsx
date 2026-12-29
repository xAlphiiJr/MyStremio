// MyStremio: multi-select variant of MultiselectMenu (stays open, every checked option shows the checkmark).

import React, { useCallback, useState } from 'react';
import classNames from 'classnames';
import useBinaryState from 'stremio/common/useBinaryState';
import Popup from 'stremio/components/Popup';
import Label from 'stremio/components/MultiselectMenu/Label';
import Option from 'stremio/components/MultiselectMenu/Dropdown/Option';
import menuStyles from 'stremio/components/MultiselectMenu/MultiselectMenu.less';
import dropdownStyles from 'stremio/components/MultiselectMenu/Dropdown/Dropdown.less';

type Item = {
    id: string,
    label: string,
};

type Props = {
    items: Item[],
    selected: string[],
    emptyLabel: string,
    onToggle: (id: string, checked: boolean) => void,
};

const SUMMARY_BUDGET = 28;

// "English, German, +2": as many labels as fit the budget, then the remaining count.
const summarize = (labels: string[], emptyLabel: string) => {
    if (labels.length === 0) return emptyLabel;
    const shown: string[] = [];
    for (const label of labels) {
        const rest = labels.length - shown.length - 1;
        const candidate = [...shown, label].join(', ') + (rest > 0 ? `, +${rest}` : '');
        if (candidate.length > SUMMARY_BUDGET && shown.length > 0) break;
        shown.push(label);
    }
    const rest = labels.length - shown.length;
    return shown.join(', ') + (rest > 0 ? `, +${rest}` : '');
};

const ChecklistMenu = ({ items, selected, emptyLabel, onToggle }: Props) => {
    const [open, , close, toggle] = useBinaryState(false);
    const [autoFocus, setAutoFocus] = useState(false);

    const text = summarize(selected
        .map((id) => items.find((item) => item.id === id)?.label)
        .filter((label): label is string => typeof label === 'string'), emptyLabel);

    const onLabelClick = useCallback((event: React.MouseEvent<HTMLDivElement>) => {
        setAutoFocus(event.detail === 0);
        toggle();
    }, [toggle]);

    const onSelect = useCallback((id: string) => {
        onToggle(id, !selected.includes(id));
    }, [selected, onToggle]);

    const renderLabel = useCallback(({ ref, className }: { ref: React.Ref<HTMLDivElement>, className?: string }) => (
        <div ref={ref} className={classNames('multiselect', menuStyles['multiselect-menu'], { [menuStyles['active']]: open }, className)}>
            <Label text={text} open={open} onClick={onLabelClick} />
        </div>
    ), [text, open, onLabelClick]);

    const renderMenu = useCallback(() => open ? (
        <div className={classNames(dropdownStyles['dropdown'], dropdownStyles['open'])} role={'listbox'} aria-multiselectable={true}>
            {
                items.map(({ id, label }) => (
                    <Option
                        key={id}
                        option={{ label, value: id }}
                        selectedValue={selected.includes(id) ? id : undefined}
                        onSelect={onSelect}
                    />
                ))
            }
        </div>
    ) : null, [open, items, selected, onSelect]);

    return (
        <Popup
            open={open}
            portal={true}
            autoFocus={autoFocus}
            menuClassName={menuStyles['menu-popup']}
            onCloseRequest={close}
            renderLabel={renderLabel}
            renderMenu={renderMenu}
        />
    );
};

export { summarize };

export default ChecklistMenu;
