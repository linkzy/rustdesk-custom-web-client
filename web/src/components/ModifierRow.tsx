import { useCallback } from 'react';
import { armModifier, type OneShot } from '../utils/pointerInput';
import { useI18n } from '../i18n';
import styles from './ModifierRow.module.css';

interface ModifierRowProps {
  oneShot: OneShot;
  onModifierChange: (newState: OneShot) => void;
  onSpecialKey: (key: 'Escape' | 'Tab' | 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight') => void;
}

export function ModifierRow({ oneShot, onModifierChange, onSpecialKey }: ModifierRowProps) {
  const { t } = useI18n();

  const handleModifierClick = useCallback(
    (key: keyof OneShot) => {
      const isAlreadyArmed = oneShot[key];
      if (isAlreadyArmed) {
        // Already armed: clicking again toggles it off
        onModifierChange({ ...oneShot, [key]: false });
      } else {
        // Arm this modifier
        const newState = armModifier(oneShot, key);
        onModifierChange(newState);
      }
    },
    [oneShot, onModifierChange],
  );

  const getModifierLabel = (key: 'ctrl' | 'alt' | 'shift'): string => {
    const keyMap: Record<'ctrl' | 'alt' | 'shift', 'keyboard.ctrl' | 'keyboard.alt' | 'keyboard.shift'> = {
      ctrl: 'keyboard.ctrl',
      alt: 'keyboard.alt',
      shift: 'keyboard.shift',
    };
    const keyLabel = t(keyMap[key]);
    return oneShot[key] ? `${keyLabel} ✓` : keyLabel;
  };

  const handlePreventFocus = (e: React.PointerEvent) => {
    e.preventDefault();
  };

  return (
    <div className={styles.modifierRow} role="toolbar" aria-label={t('keyboard.modifierRow')}>
      <button
        className={`${styles.modifierBtn} ${oneShot.ctrl ? styles.modifierBtnActive : ''}`}
        onClick={() => handleModifierClick('ctrl')}
        onPointerDown={handlePreventFocus}
        title={t('keyboard.modifierArmed', { key: 'Ctrl' })}
        aria-pressed={oneShot.ctrl}
      >
        {getModifierLabel('ctrl')}
      </button>
      <button
        className={`${styles.modifierBtn} ${oneShot.alt ? styles.modifierBtnActive : ''}`}
        onClick={() => handleModifierClick('alt')}
        onPointerDown={handlePreventFocus}
        title={t('keyboard.modifierArmed', { key: 'Alt' })}
        aria-pressed={oneShot.alt}
      >
        {getModifierLabel('alt')}
      </button>
      <button
        className={`${styles.modifierBtn} ${oneShot.shift ? styles.modifierBtnActive : ''}`}
        onClick={() => handleModifierClick('shift')}
        onPointerDown={handlePreventFocus}
        title={t('keyboard.modifierArmed', { key: 'Shift' })}
        aria-pressed={oneShot.shift}
      >
        {getModifierLabel('shift')}
      </button>

      <div className={styles.spacer} />

      <button
        className={styles.modifierBtn}
        onClick={() => onSpecialKey('Escape')}
        onPointerDown={handlePreventFocus}
        title={t('keyboard.esc')}
      >
        {t('keyboard.esc')}
      </button>
      <button
        className={styles.modifierBtn}
        onClick={() => onSpecialKey('Tab')}
        onPointerDown={handlePreventFocus}
        title={t('keyboard.tab')}
      >
        {t('keyboard.tab')}
      </button>
      <button
        className={styles.modifierBtn}
        onClick={() => onSpecialKey('ArrowUp')}
        onPointerDown={handlePreventFocus}
        title={t('keyboard.arrowUp')}
      >
        {t('keyboard.arrowUp')}
      </button>
      <button
        className={styles.modifierBtn}
        onClick={() => onSpecialKey('ArrowDown')}
        onPointerDown={handlePreventFocus}
        title={t('keyboard.arrowDown')}
      >
        {t('keyboard.arrowDown')}
      </button>
      <button
        className={styles.modifierBtn}
        onClick={() => onSpecialKey('ArrowLeft')}
        onPointerDown={handlePreventFocus}
        title={t('keyboard.arrowLeft')}
      >
        {t('keyboard.arrowLeft')}
      </button>
      <button
        className={styles.modifierBtn}
        onClick={() => onSpecialKey('ArrowRight')}
        onPointerDown={handlePreventFocus}
        title={t('keyboard.arrowRight')}
      >
        {t('keyboard.arrowRight')}
      </button>
    </div>
  );
}
