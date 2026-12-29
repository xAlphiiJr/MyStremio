import React, { useCallback } from 'react';
import classNames from 'classnames';
import styles from './Profiles.less';

const PIN_LENGTH = 4;

type Props = {
    className?: string,
    label: string,
    value: string,
    autoFocus?: boolean,
    onChange: (value: string) => void,
};

// One real input stretched over four cells: typing, paste, backspace and screen readers work natively.
const PinCode = ({ className, label, value, autoFocus, onChange }: Props) => {
    const onInput = useCallback((event: React.ChangeEvent<HTMLInputElement>) => {
        onChange(event.target.value.replace(/\D/g, '').slice(0, PIN_LENGTH));
    }, [onChange]);

    return (
        <div className={classNames(className, styles['pin-code'])}>
            <input
                className={styles['pin-input']}
                type={'password'}
                inputMode={'numeric'}
                autoComplete={'off'}
                maxLength={PIN_LENGTH}
                aria-label={label}
                autoFocus={autoFocus}
                value={value}
                onChange={onInput}
            />
            {
                Array.from({ length: PIN_LENGTH }, (_, index) => (
                    <div key={index} className={classNames(styles['pin-cell'], { [styles['filled']]: index < value.length, [styles['current']]: index === Math.min(value.length, PIN_LENGTH - 1) })} />
                ))
            }
        </div>
    );
};

export { PIN_LENGTH };

export default PinCode;
