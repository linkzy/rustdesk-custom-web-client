import { useState, useEffect, useRef, useCallback } from 'react';
import { useGateway } from './hooks/useGateway';
import { useCoarsePointer } from './hooks/useCoarsePointer';
import { ConnectForm } from './components/ConnectForm';
import { RemoteScreen } from './components/RemoteScreen';
import { DebugPanel } from './components/DebugPanel';
import { StatsOverlay } from './components/StatsOverlay';
import { ThemeSelect } from './components/ThemeSelect';
import { LanguageSelect } from './components/LanguageSelect';
import { useTheme } from './utils/theme';
import { useI18n } from './i18n';
import { commitPasswordAfterConnect, discardPasswordAttempt } from './utils/passwordStorage';
import { readPointerMode, writePointerMode, type PointerMode } from './utils/pointerInput';
import styles from './App.module.css';

function App() {
  const [state, controls] = useGateway();
  const isConnected = state.status === 'connected';
  const appRef = useRef<HTMLDivElement>(null);

  const [showDebug, setShowDebug] = useState<boolean>(() => {
    return localStorage.getItem('rclient_debug_visible') === 'true';
  });

  const [fitToWindow, setFitToWindow] = useState<boolean>(() => {
    return localStorage.getItem('rclient_fit') !== 'false';
  });

  const [pointerMode, setPointerMode] = useState<PointerMode>(() => readPointerMode());

  const [keyboardOpen, setKeyboardOpen] = useState(false);

  const [isFullscreen, setIsFullscreen] = useState(false);

  // Coarse pointer (a finger): the toolbar switches to a compact, icon-only
  // form with the secondary actions behind an overflow menu, so it fits a phone.
  const coarsePointer = useCoarsePointer();
  const [overflowOpen, setOverflowOpen] = useState(false);

  const theme = useTheme();
  const { locale, setLocale, t } = useI18n();

  useEffect(() => {
    const onChange = () => setIsFullscreen(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);

  // The password is persisted only after a successful connection, and only
  // when the user ticked "Remember password" in the form.
  useEffect(() => {
    if (state.status === 'connected') commitPasswordAfterConnect();
    else if (state.status === 'error') discardPasswordAttempt();
  }, [state.status]);

  const toggleFullscreen = useCallback(() => {
    if (document.fullscreenElement) {
      document.exitFullscreen();
    } else {
      appRef.current?.requestFullscreen();
    }
  }, []);

  const toggleFit = () => {
    setFitToWindow(prev => {
      const next = !prev;
      localStorage.setItem('rclient_fit', String(next));
      return next;
    });
  };

  const togglePointerMode = () => {
    setPointerMode((prev) => {
      const next: PointerMode = prev === 'trackpad' ? 'direct' : 'trackpad';
      writePointerMode(next);
      return next;
    });
  };

  return (
    <div className={styles.app} ref={appRef}>
      {isConnected ? (
        <>
          {!isFullscreen && (
            <div className={styles.toolbar} role="toolbar" aria-label={t('toolbar.label')}>
              {!coarsePointer && <span className={styles.toolbarTitle}>rclient</span>}
              <span className={styles.toolbarInfo}>
                {state.remoteWidth}×{state.remoteHeight} · {state.codec?.toUpperCase()}
              </span>
              <button
                className={`${styles.toolbarBtn} ${fitToWindow ? styles.toolbarBtnActive : ''}`}
                onClick={toggleFit}
                title={fitToWindow ? t('toolbar.fitTitleOn') : t('toolbar.fitTitleOff')}
                aria-pressed={fitToWindow}
                aria-label={fitToWindow ? t('toolbar.fitAriaOn') : t('toolbar.fitAriaOff')}
              >
                <span className={styles.btnIcon} aria-hidden="true">
                  {fitToWindow ? '⊡' : '1:1'}
                </span>
                {fitToWindow && (
                  <span className={styles.btnLabel} aria-hidden="true">
                    {t('toolbar.fit')}
                  </span>
                )}
              </button>
              <button
                className={`${styles.toolbarBtn} ${pointerMode === 'trackpad' ? styles.toolbarBtnActive : ''}`}
                onClick={togglePointerMode}
                title={pointerMode === 'trackpad' ? t('toolbar.trackpadTitle') : t('toolbar.directTitle')}
                aria-pressed={pointerMode === 'trackpad'}
                aria-label={t('toolbar.pointerMode')}
                data-testid="pointer-mode-toggle"
              >
                <span className={`${styles.btnIcon} ${styles.btnIconMobileOnly}`} aria-hidden="true">
                  {pointerMode === 'trackpad' ? '✥' : '☝'}
                </span>
                <span className={styles.btnLabel} aria-hidden="true">
                  {pointerMode === 'trackpad' ? t('toolbar.trackpad') : t('toolbar.direct')}
                </span>
              </button>
              <button
                className={styles.toolbarBtn}
                onClick={() => setKeyboardOpen(!keyboardOpen)}
                title={t('toolbar.keyboardTitle')}
                aria-label={t('toolbar.keyboard')}
                data-testid="keyboard-toggle"
              >
                <span className={styles.btnIcon} aria-hidden="true">⌨</span>
                <span className={styles.btnLabel} aria-hidden="true">
                  {t('toolbar.keyboard')}
                </span>
              </button>
              <button
                className={styles.toolbarBtn}
                onClick={toggleFullscreen}
                title={t('toolbar.fullscreen')}
                aria-label={t('toolbar.enterFullscreen')}
              >
                <span className={styles.btnIcon} aria-hidden="true">⛶</span>
                <span className={styles.btnLabel} aria-hidden="true">
                  {t('toolbar.fullscreen')}
                </span>
              </button>
              {coarsePointer ? (
                <>
                  <button
                    className={styles.toolbarOverflowBtn}
                    onClick={() => setOverflowOpen((v) => !v)}
                    title={t('toolbar.more')}
                    aria-label={t('toolbar.more')}
                    aria-haspopup="menu"
                    aria-expanded={overflowOpen}
                    data-testid="toolbar-overflow"
                  >
                    <span aria-hidden="true">⋯</span>
                  </button>
                  {overflowOpen && (
                    <div className={styles.toolbarOverflowMenu} role="menu">
                      <LanguageSelect
                        className={styles.menuSelect}
                        value={locale}
                        onChange={(next) => {
                          setLocale(next);
                          setOverflowOpen(false);
                        }}
                        t={t}
                      />
                      <ThemeSelect
                        className={styles.menuSelect}
                        value={theme.preference}
                        onChange={(next) => {
                          theme.setPreference(next);
                          setOverflowOpen(false);
                        }}
                        t={t}
                      />
                    </div>
                  )}
                </>
              ) : (
                <>
                  <LanguageSelect
                    className={styles.themeSelect}
                    value={locale}
                    onChange={setLocale}
                    t={t}
                  />
                  <ThemeSelect
                    className={styles.themeSelect}
                    value={theme.preference}
                    onChange={theme.setPreference}
                    t={t}
                  />
                </>
              )}
              <button
                className={styles.disconnectBtn}
                onClick={controls.disconnect}
                aria-label={t('toolbar.disconnect')}
              >
                <span className={`${styles.btnIcon} ${styles.btnIconMobileOnly}`} aria-hidden="true">⏻</span>
                <span className={styles.btnLabel} aria-hidden="true">
                  {t('toolbar.disconnect')}
                </span>
              </button>
            </div>
          )}
          <div className={isFullscreen ? styles.screenFullscreen : (fitToWindow ? styles.screenFit : styles.screenNative)}>
            <RemoteScreen
              state={state}
              controls={controls}
              onLog={controls.addLog}
              fitToWindow={fitToWindow}
              pointerMode={pointerMode}
              keyboardOpen={keyboardOpen}
            />
          </div>
          {showDebug && !isFullscreen && <StatsOverlay stats={state.stats} t={t} />}
        </>
      ) : (
        <ConnectForm
          onConnect={(id, pw, cfg, token) => controls.connect(id, pw, cfg, token)}
          onDisconnect={controls.disconnect}
          status={state.status}
          error={state.error}
          reconnect={state.reconnect}
          showDebug={showDebug}
          onShowDebugChange={setShowDebug}
          theme={theme.preference}
          onThemeChange={theme.setPreference}
          locale={locale}
          onLocaleChange={setLocale}
          t={t}
        />
      )}
      {showDebug && !isFullscreen && <DebugPanel logs={state.logs} t={t} />}
    </div>
  );
}

export default App;
